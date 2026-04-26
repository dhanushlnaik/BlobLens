require('dotenv').config()
const { ELProvider } = require('./src/el')
const { CLProvider }  = require('./src/cl')
const {
  BLOB_SIZE, PECTRA_FORK_BLOCK,
  commitmentToVersionedHash, countNonZeroBytes,
  computeBlobBaseFee, deriveSlot,
  fmt, short, pct,
} = require('./src/utils')

if (!process.env.INFURA_URL) {
  console.error('ERROR: INFURA_URL not set. Copy .env.example to .env and fill in credentials.')
  process.exit(1)
}

// ── Providers ─────────────────────────────────────────────────────────────────
//
// EL — Infura JSON-RPC (eth_blockNumber, eth_getBlockByNumber)
// CL — PublicNode standard Beacon API (/eth/v1/beacon/blob_sidecars/{slot})

const el = new ELProvider(process.env.INFURA_URL)

const clPublicNode = new CLProvider(
  process.env.BEACON_API_PUBLICNODE || 'https://ethereum-beacon-api.publicnode.com',
  'PublicNode'
)

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const LINE  = '═'.repeat(67)
  const DLINE = '─'.repeat(67)

  // ── Determine target block ────────────────────────────────────────────────

  let targetBlock
  if (process.env.TARGET_BLOCK?.trim()) {
    targetBlock = parseInt(process.env.TARGET_BLOCK)
    console.log(`Target block from env: ${targetBlock}`)
  } else {
    const latest = await el.getLatestBlockNumber()
    targetBlock = latest - 5
    console.log(`Latest block: ${latest} → starting at ${targetBlock} (latest - 5)`)
  }

  // ── Scan back to find a block with blob txs ───────────────────────────────

  let rawBlock = null
  const MAX_SCAN = 50
  for (let i = 0; i < MAX_SCAN; i++) {
    const bn = targetBlock - i
    process.stdout.write(`Fetching block ${bn}...`)
    const candidate = await el.getBlock(bn)
    if (!candidate) { console.log(' not found, stopping'); break }
    const count = (candidate.transactions || []).filter(tx => tx.type === '0x3').length
    console.log(` ${count} blob tx(s)`)
    if (count > 0) { rawBlock = candidate; targetBlock = bn; break }
  }

  if (!rawBlock) {
    console.error(`No blob transactions found in the last ${MAX_SCAN} blocks.`)
    process.exit(1)
  }

  const { blockNumber, timestamp, excessBlobGas, blobGasUsed, blobTxs, blobIndex } = el.parseBlock(rawBlock)
  const slot         = deriveSlot(rawBlock.timestamp)
  const blockTime    = new Date(timestamp * 1000).toISOString()
  const blobBaseFee  = excessBlobGas != null ? computeBlobBaseFee(excessBlobGas, blockNumber) : null
  const totalBlobsEL = blobIndex.length

  // ── Fetch CL data ─────────────────────────────────────────────────────────

  console.log(`\nFetching sidecars for slot ${slot} from PublicNode...`)
  const pnResult   = await clPublicNode.getBlobSidecars(slot)
  const pnSidecars = pnResult.sidecars

  // ── Print Report ──────────────────────────────────────────────────────────

  console.log('\n' + LINE)
  console.log(`BLOCK ${blockNumber}  |  Slot: ${slot}  |  ${blockTime}`)
  console.log(LINE)

  // ── EL Section (Infura) ───────────────────────────────────────────────────

  console.log('\nEL SOURCE (Infura — eth_getBlockByNumber + Type 3 filter)')
  console.log(`  Type 3 transactions found: ${blobTxs.length}`)
  console.log(`  Total blobs referenced:    ${totalBlobsEL}`)
  console.log(excessBlobGas != null
    ? `  excess_blob_gas:           ${fmt(excessBlobGas)}  ✅`
    : `  excess_blob_gas:           ❌ NOT PRESENT`)
  if (blobGasUsed != null) {
    const expected = totalBlobsEL * BLOB_SIZE
    const mark = blobGasUsed === expected ? '✅' : `⚠️  (expected ${fmt(expected)})`
    console.log(`  blobGasUsed:               ${fmt(blobGasUsed)}  ${mark}`)
  } else {
    console.log(`  blobGasUsed:               ❌ NOT PRESENT`)
  }
  if (blobBaseFee != null) {
    const gweiStr  = blobBaseFee >= 1_000_000_000n
      ? (Number(blobBaseFee) / 1e9).toFixed(4) + ' gwei'
      : (Number(blobBaseFee) / 1e9).toExponential(3) + ' gwei'
    const forkLabel = blockNumber >= PECTRA_FORK_BLOCK ? 'post-Pectra fraction=5007716' : 'pre-Pectra fraction=3338477'
    console.log(`  blob_base_fee (computed):  ${fmt(blobBaseFee)} wei  (${gweiStr})  [${forkLabel}]`)
  }

  for (let t = 0; t < blobTxs.length; t++) {
    const tx        = blobTxs[t]
    const hashes    = tx.blobVersionedHashes || []
    const maxFeeWei = tx.maxFeePerBlobGas ? parseInt(tx.maxFeePerBlobGas, 16) : null
    console.log(`\n${DLINE}`)
    console.log(`TX ${t + 1}/${blobTxs.length}  ${short(tx.hash)} | from: ${tx.from} | rollup: ${tx._rollup} | blobs: ${hashes.length}`)
    console.log(`  tx.type == "0x3":       ✅ ${tx.type}`)
    if (tx.blobVersionedHashes) {
      console.log(`  blobVersionedHashes:   ✅ array[${hashes.length}]`)
      hashes.forEach((h, i) => console.log(`    [${i}] ${h}`))
    } else {
      console.log(`  blobVersionedHashes:   ❌ NOT PRESENT`)
    }
    if (maxFeeWei != null) {
      console.log(`  maxFeePerBlobGas:      ✅ ${fmt(maxFeeWei)} wei  (${(maxFeeWei / 1e9).toFixed(4)} gwei)`)
    } else {
      console.log(`  maxFeePerBlobGas:      ❌ NOT PRESENT`)
    }
  }

  // ── CL Section (PublicNode) ───────────────────────────────────────────────

  console.log('\n' + DLINE)
  console.log(`\nCL SOURCE (PublicNode)`)
  console.log(`  Fetch time: ${pnResult.elapsedMs}ms  ${pnResult.elapsedMs < 12000 ? '✅ within 12s slot' : '⚠️  exceeds slot'}`)

  if (pnResult.error) {
    console.log(`  ❌ ERROR: ${pnResult.error}`)
  } else {
    console.log(`  Sidecars returned: ${pnSidecars.length}`)

    for (const sidecar of pnSidecars) {
      const idx      = parseInt(sidecar.index)
      const hasBlob  = !!sidecar.blob
      const blobLen  = hasBlob ? (sidecar.blob.length - 2) / 2 : 0
      const nonZero  = hasBlob ? countNonZeroBytes(sidecar.blob) : 0
      const fullness = hasBlob ? (nonZero / BLOB_SIZE * 100).toFixed(1) : 'N/A'
      const isGhost  = hasBlob && nonZero / BLOB_SIZE < 0.01

      let commitCheck = 'N/A (no EL entry at this index)'
      if (sidecar.kzg_commitment && blobIndex[idx]) {
        const derived  = commitmentToVersionedHash(sidecar.kzg_commitment)
        const expected = blobIndex[idx].versionedHash
        commitCheck = derived.toLowerCase() === expected.toLowerCase()
          ? `✅ matches EL hash[${idx}]`
          : `⚠️  MISMATCH\n      derived:  ${derived}\n      EL hash:  ${expected}`
      }

      console.log(`\n  Sidecar ${idx}:`)
      console.log(`    kzg_commitment:  ${short(sidecar.kzg_commitment)}`)
      console.log(`    commitment→hash: ${commitCheck}`)
      if (hasBlob) {
        console.log(`    blob size:       ${fmt(blobLen)} bytes  ${blobLen === BLOB_SIZE ? '✅' : `⚠️  expected ${BLOB_SIZE}`}`)
        console.log(`    non-zero bytes:  ${fmt(nonZero)}`)
        console.log(`    fullness:        ${fullness}%`)
        console.log(`    ghost blob:      ${isGhost ? 'YES 👻' : 'NO'}`)
      } else {
        console.log(`    blob content:    ❌ NOT IN RESPONSE`)
      }
    }
  }

  // ── Matching Validation ───────────────────────────────────────────────────

  console.log('\n' + DLINE)
  console.log('\nMATCHING VALIDATION')
  console.log(`  Blob versioned hashes from EL: ${totalBlobsEL}`)
  console.log(`  Sidecars from CL (PublicNode): ${pnSidecars.length}`)

  let matched    = 0
  const byRollup = {}

  if (totalBlobsEL > 0 && pnSidecars.length > 0) {
    const checkLen = Math.min(totalBlobsEL, pnSidecars.length)
    for (let i = 0; i < checkLen; i++) {
      const entry   = blobIndex[i]
      const sidecar = pnSidecars[i]
      if (!entry || !sidecar?.kzg_commitment) continue
      const isMatch = commitmentToVersionedHash(sidecar.kzg_commitment).toLowerCase() === entry.versionedHash.toLowerCase()
      if (isMatch) matched++
      const rollup   = entry.tx._rollup
      if (!byRollup[rollup]) byRollup[rollup] = []
      const nonZero  = sidecar.blob ? countNonZeroBytes(sidecar.blob) : null
      const fullness = nonZero != null ? (nonZero / BLOB_SIZE * 100).toFixed(1) : '?'
      byRollup[rollup].push(`Sidecar ${i} (${fullness}%${nonZero != null && nonZero / BLOB_SIZE < 0.01 ? ' 👻' : ''})`)
    }
    console.log(`  Successfully matched: ${matched} / ${Math.min(totalBlobsEL, pnSidecars.length)}`)
    console.log()
    for (const [rollup, blobs] of Object.entries(byRollup)) {
      console.log(`  TX ${rollup} → ${blobs.join(', ')}`)
    }
  } else {
    if (totalBlobsEL === 0)                         console.log('  ⚠️  No blob txs — cannot match')
    if (pnSidecars.length === 0 && !pnResult.error) console.log('  ⚠️  No sidecars from PublicNode — cannot match')
  }

  // ── Validation Checklist ──────────────────────────────────────────────────

  const hasBlobHashes = blobTxs.some(tx => (tx.blobVersionedHashes || []).length > 0)
  const hasMaxFee     = blobTxs.some(tx => tx.maxFeePerBlobGas)
  const blobContent   = pnSidecars.some(s => s.blob && s.blob.length > 2)
  const correctSize   = pnSidecars.filter(s => s.blob).every(s => (s.blob.length - 2) / 2 === BLOB_SIZE)
  const checkLen      = Math.min(totalBlobsEL, pnSidecars.length)
  const allKzgMatch   = checkLen > 0 && pnSidecars.slice(0, checkLen).every((s, i) => {
    if (!s.kzg_commitment || !blobIndex[i]) return false
    return commitmentToVersionedHash(s.kzg_commitment).toLowerCase() === blobIndex[i].versionedHash.toLowerCase()
  })

  console.log('\n' + DLINE)
  console.log('\nVALIDATION CHECKLIST')

  console.log('\n  EL (Infura):')
  console.log(`  [${blobTxs.length > 0    ? '✅' : '? '}] tx.type == "0x3" on blob transactions`)
  console.log(`  [${hasBlobHashes         ? '✅' : '❌'}] tx.blobVersionedHashes is an array of strings`)
  console.log(`  [${hasMaxFee             ? '✅' : '❌'}] tx.maxFeePerBlobGas present on Type 3 txs`)
  console.log(`  [${excessBlobGas != null ? '✅' : '❌'}] block.excessBlobGas present`)
  console.log(`  [${blobGasUsed   != null ? '✅' : '❌'}] block.blobGasUsed present`)
  console.log(`  [  ] Type 3 tx count this block: ${blobTxs.length}`)

  console.log('\n  CL (PublicNode):')
  console.log(`  [${!pnResult.error              ? '✅' : '❌'}] Reachable${pnResult.error ? ' — ' + pnResult.error : ''}`)
  console.log(`  [${blobContent                  ? '✅' : '❌'}] Full blob content (131072 bytes) returned`)
  console.log(`  [${blobContent && correctSize   ? '✅' : '❌'}] Blob byte length == 131072`)
  console.log(`  [${allKzgMatch                  ? '✅' : (checkLen === 0 ? '? ' : '❌')}] KZG commitments → versioned hashes match EL`)
  console.log(`  [${pnResult.elapsedMs < 12000   ? '✅' : '⚠️'}] Sidecar fetch < 12s slot (${pnResult.elapsedMs}ms)`)

  console.log('\n  Matching:')
  if (checkLen > 0) {
    console.log(`  [${matched === checkLen ? '✅' : '⚠️'}] EL hashes match CL sidecars (${matched}/${checkLen})`)
  } else {
    console.log('  [? ] Cannot assess — need both EL blob txs and CL sidecars')
  }

  // ── Blob Efficiency ───────────────────────────────────────────────────────

  if (blobContent) {
    const statsBlobs    = pnSidecars.filter(s => s.blob)
    const totalNonZero  = statsBlobs.reduce((sum, b) => sum + countNonZeroBytes(b.blob), 0)
    const totalPossible = statsBlobs.length * BLOB_SIZE
    const ghostCount    = statsBlobs.filter(b => countNonZeroBytes(b.blob) / BLOB_SIZE < 0.01).length

    console.log('\nBLOB EFFICIENCY')
    console.log(`  Total bytes used:  ${fmt(totalNonZero)} / ${fmt(totalPossible)} possible (${pct(totalNonZero, totalPossible)})`)
    console.log(`  Ghost blobs:       ${ghostCount} / ${statsBlobs.length}`)

    const rollupEff = {}
    for (let i = 0; i < Math.min(pnSidecars.length, blobIndex.length); i++) {
      const s = pnSidecars[i]; const entry = blobIndex[i]
      if (!s?.blob || !entry) continue
      const r = entry.tx._rollup
      if (!rollupEff[r]) rollupEff[r] = { total: 0, count: 0 }
      rollupEff[r].total += countNonZeroBytes(s.blob)
      rollupEff[r].count++
    }
    const sorted = Object.entries(rollupEff)
      .map(([name, s]) => ({ name, avg: s.total / (s.count * BLOB_SIZE), count: s.count }))
      .sort((a, b) => b.avg - a.avg)

    if (sorted.length > 0) {
      console.log(`  Most efficient:    ${sorted[0].name} (${(sorted[0].avg * 100).toFixed(1)}%, ${sorted[0].count} blob${sorted[0].count > 1 ? 's' : ''})`)
      if (sorted.length > 1) {
        const last = sorted[sorted.length - 1]
        console.log(`  Least efficient:   ${last.name} (${(last.avg * 100).toFixed(1)}%, ${last.count} blob${last.count > 1 ? 's' : ''})`)
      }
    }
  }

  console.log('\n' + LINE + '\n')
}

main().catch(err => {
  console.error('\nFATAL ERROR:', err.message)
  if (err.response) {
    console.error('HTTP status:', err.response.status)
    console.error('Body:', JSON.stringify(err.response.data, null, 2).slice(0, 500))
  }
  process.exit(1)
})
