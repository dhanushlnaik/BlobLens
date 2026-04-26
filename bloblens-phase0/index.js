require('dotenv').config()
const fs = require('fs')
const path = require('path')
const { ELProvider } = require('./src/el')
const { BLOB_SIZE, PECTRA_FORK_BLOCK, computeBlobBaseFee, deriveSlot, fmt, short } = require('./src/utils')

if (!process.env.INFURA_URL) {
  console.error('ERROR: INFURA_URL not set.')
  process.exit(1)
}

const el = new ELProvider(process.env.INFURA_URL)

async function main() {
  const LINE = '═'.repeat(67)
  const DLINE = '─'.repeat(67)

  // Determine target block
  let targetBlock
  if (process.env.TARGET_BLOCK?.trim()) {
    targetBlock = parseInt(process.env.TARGET_BLOCK)
  } else {
    const latest = await el.getLatestBlockNumber()
    targetBlock = latest - 5
    console.log(`Latest block: ${latest} → scanning from ${targetBlock}`)
  }

  // Scan back to find a block with blob txs
  let rawBlock = null
  for (let i = 0; i < 50; i++) {
    const bn = targetBlock - i
    process.stdout.write(`Block ${bn}...`)
    const candidate = await el.getBlock(bn)
    if (!candidate) { console.log(' not found'); break }
    const count = (candidate.transactions || []).filter(tx => tx.type === '0x3').length
    console.log(` ${count} blob tx(s)`)
    if (count > 0) { rawBlock = candidate; targetBlock = bn; break }
  }

  if (!rawBlock) { console.error('No blob transactions found.'); process.exit(1) }

  const { blockNumber, timestamp, excessBlobGas, blobGasUsed, blobTxs, blobIndex } = el.parseBlock(rawBlock)
  const slot = deriveSlot(rawBlock.timestamp)
  const blockTime = new Date(timestamp * 1000).toISOString()
  const blobBaseFee = excessBlobGas != null ? computeBlobBaseFee(excessBlobGas, blockNumber) : null

  console.log('\n' + LINE)
  console.log(`INFURA EL — BLOCK ${blockNumber}  |  Slot: ${slot}  |  ${blockTime}`)
  console.log(LINE)

  // ── Block-level fields ────────────────────────────────────────────────────

  console.log('\nBLOCK HEADER FIELDS')
  const SKIP_KEYS = new Set(['transactions', 'withdrawals', 'uncles'])
  for (const k of Object.keys(rawBlock)) {
    if (SKIP_KEYS.has(k)) continue
    let v = rawBlock[k]
    if (Array.isArray(v)) v = `[array, ${v.length} items]`
    console.log(`  ${k.padEnd(26)} ${v ?? '(not present)'}`)
  }
  if (rawBlock.uncles?.length) {
    console.log(`  ${'uncles'.padEnd(26)} [${rawBlock.uncles.join(', ')}]`)
  }
  if (rawBlock.withdrawals?.length) {
    console.log(`  ${'withdrawals'.padEnd(26)} [array, ${rawBlock.withdrawals.length} items]`)
  }

  // Derived / computed
  console.log('\n  --- derived ---')
  console.log(`  ${'slot'.padEnd(20)} ${slot}`)
  console.log(`  ${'excessBlobGas (dec)'.padEnd(20)} ${excessBlobGas != null ? fmt(excessBlobGas) : '(not present)'}`)
  console.log(`  ${'blobGasUsed (dec)'.padEnd(20)} ${blobGasUsed != null ? fmt(blobGasUsed) : '(not present)'}`)
  if (blobBaseFee != null) {
    const forkLabel = blockNumber >= PECTRA_FORK_BLOCK ? 'post-Pectra' : 'pre-Pectra'
    const gweiStr = (Number(blobBaseFee) / 1e9).toExponential(3) + ' gwei'
    console.log(`  ${'blob_base_fee'.padEnd(20)} ${fmt(blobBaseFee)} wei  (${gweiStr})  [${forkLabel}]`)
  }
  console.log(`  ${'total transactions'.padEnd(20)} ${(rawBlock.transactions || []).length}`)
  console.log(`  ${'Type 3 (blob) txs'.padEnd(20)} ${blobTxs.length}`)

  // ── Type 3 transactions ───────────────────────────────────────────────────

  console.log('\n' + DLINE)
  console.log(`\nTYPE 3 TRANSACTIONS (${blobTxs.length} found)\n`)

  let globalBlobIdx = 0
  for (let t = 0; t < blobTxs.length; t++) {
    const tx = blobTxs[t]
    const hashes = tx.blobVersionedHashes || []

    console.log(`TX ${t + 1}/${blobTxs.length}  ${short(tx.hash)}`)
    console.log(`  from:                ${tx.from}`)
    console.log(`  rollup:              ${tx._rollup}`)
    console.log(`  to:                  ${tx.to}`)
    console.log(`  nonce:               ${parseInt(tx.nonce, 16)}`)
    console.log(`  type:                ${tx.type}`)
    console.log(`  blobVersionedHashes: [${hashes.length}]`)
    hashes.forEach((h, i) => console.log(`    [${globalBlobIdx + i}] ${h}`))
    console.log(`  maxFeePerBlobGas:    ${tx.maxFeePerBlobGas ? fmt(parseInt(tx.maxFeePerBlobGas, 16)) + ' wei' : '(not present)'}`)
    console.log(`  maxFeePerGas:        ${tx.maxFeePerGas ? fmt(parseInt(tx.maxFeePerGas, 16)) + ' wei' : '(not present)'}`)
    console.log(`  maxPriorityFeePerGas:${tx.maxPriorityFeePerGas ? fmt(parseInt(tx.maxPriorityFeePerGas, 16)) + ' wei' : '(not present)'}`)
    console.log(`  gas:                 ${parseInt(tx.gas, 16)}`)
    console.log(`  value:               ${tx.value}`)

    globalBlobIdx += hashes.length
    if (t < blobTxs.length - 1) console.log()
  }

  // ── Summary ───────────────────────────────────────────────────────────────

  console.log('\n' + DLINE)
  console.log('\nSUMMARY')
  console.log(`  Total blobs in block:  ${blobIndex.length}`)
  console.log(`  blobGasUsed:           ${blobGasUsed != null ? fmt(blobGasUsed) : 'N/A'} (= ${blobIndex.length} × ${BLOB_SIZE})`)

  const rollups = {}
  for (const entry of blobIndex) {
    const r = entry.tx._rollup
    rollups[r] = (rollups[r] || 0) + 1
  }
  for (const [rollup, count] of Object.entries(rollups)) {
    console.log(`  ${rollup.padEnd(20)} ${count} blob${count > 1 ? 's' : ''}`)
  }

  console.log('\n' + LINE + '\n')

  // ── Raw JSON dump ─────────────────────────────────────────────────────────

  const outFile = path.join(__dirname, `block_${blockNumber}.json`)
  fs.writeFileSync(outFile, JSON.stringify(rawBlock, null, 2))
  console.log(`RAW BLOCK JSON → ${outFile}`)
}

main().catch(err => {
  console.error('\nFATAL ERROR:', err.message)
  process.exit(1)
})
