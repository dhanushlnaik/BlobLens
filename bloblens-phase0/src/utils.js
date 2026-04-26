const { createHash } = require('crypto')

const GENESIS_TIMESTAMP = 1606824023n
const SECONDS_PER_SLOT = 12n
const BLOB_SIZE = 131072

// EIP-7691 (Pectra, May 2025 ~block 22431084) doubled blob target and changed this fraction.
const PECTRA_FORK_BLOCK = 22431084
const UPDATE_FRACTION_PRE_PECTRA = 3338477n
const UPDATE_FRACTION_POST_PECTRA = 5007716n

function hexToBytes(hex) {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex
  return Buffer.from(h, 'hex')
}

// EIP-4844: versionedHash = 0x01 || sha256(commitment)[1:]
function commitmentToVersionedHash(kzgCommitment) {
  const digest = createHash('sha256').update(hexToBytes(kzgCommitment)).digest()
  digest[0] = 0x01
  return '0x' + digest.toString('hex')
}

function countNonZeroBytes(blobHex) {
  const hex = blobHex.startsWith('0x') ? blobHex.slice(2) : blobHex
  let count = 0
  for (let i = 0; i < hex.length; i += 2) {
    if (hex[i] !== '0' || hex[i + 1] !== '0') count++
  }
  return count
}

function fakeExponential(factor, numerator, denominator) {
  let output = 0n
  let numeratorAccum = factor * denominator
  let i = 1n
  while (numeratorAccum > 0n) {
    output += numeratorAccum
    numeratorAccum = (numeratorAccum * numerator) / (denominator * i)
    i++
  }
  return output / denominator
}

function computeBlobBaseFee(excessBlobGas, blockNumber) {
  const fraction = blockNumber >= PECTRA_FORK_BLOCK
    ? UPDATE_FRACTION_POST_PECTRA
    : UPDATE_FRACTION_PRE_PECTRA
  return fakeExponential(1n, BigInt(excessBlobGas), fraction)
}

function deriveSlot(timestampHex) {
  return (BigInt(timestampHex) - GENESIS_TIMESTAMP) / SECONDS_PER_SLOT
}

function fmt(n) {
  const s = typeof n === 'bigint' ? n.toString() : Math.round(Number(n)).toString()
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function short(hash) {
  if (!hash) return 'null'
  return hash.slice(0, 8) + '...' + hash.slice(-4)
}

function pct(numerator, denominator) {
  if (denominator === 0) return '0.0%'
  return ((numerator / denominator) * 100).toFixed(1) + '%'
}

module.exports = {
  GENESIS_TIMESTAMP, SECONDS_PER_SLOT, BLOB_SIZE,
  PECTRA_FORK_BLOCK, UPDATE_FRACTION_PRE_PECTRA, UPDATE_FRACTION_POST_PECTRA,
  hexToBytes, commitmentToVersionedHash, countNonZeroBytes,
  computeBlobBaseFee, deriveSlot, fmt, short, pct,
}
