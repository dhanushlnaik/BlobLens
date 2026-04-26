# BlobLens — Phase 0

Empirical validation scripts for Ethereum blob fee market data sources (EIP-4844).
Phase 0 is a **read-only investigation** — no database, no server, no polling. Just raw API calls and printed findings.

---

## Quick Start

```bash
cp .env.example .env
# Fill in INFURA_URL with your Infura project ID

npm install

node index.js                             # EL-only dump, scans latest block - 5
node compare.js                           # EL + CL comparison

TARGET_BLOCK=22431084 node index.js       # analyze a specific block
TARGET_BLOCK=22431084 node compare.js
```

---

## Files

### `index.js`
EL-only (Infura) diagnostic dump. Scans backwards up to 50 blocks from the target to find a block containing at least one Type 3 (blob) transaction. Prints:
- Every field Infura returns in the block header (dynamic, not hardcoded)
- Derived values: slot number, `excessBlobGas` in decimal, `blobGasUsed` in decimal, computed `blob_base_fee`
- Per-transaction detail for each Type 3 tx: `from`, rollup attribution, `to`, `blobVersionedHashes`, all fee fields
- Summary: total blobs, `blobGasUsed` check, blobs per rollup
- Raw full block JSON at the end (all fields exactly as returned by Infura)

### `compare.js`
EL + CL comparison script. Runs both data sources against the same block/slot and cross-validates them. Prints everything `index.js` prints, plus:
- CL sidecar data from PublicNode: KZG commitment, commitment→versioned hash check, blob size check (must be 131072 bytes), fullness %, ghost blob flag
- Matching validation: every EL `blobVersionedHash` matched to its CL sidecar by index
- Validation checklist: explicit ✅/❌ for every Phase 0 question
- Blob efficiency section: total bytes used vs. possible, ghost blob count, most/least efficient rollup

### `src/el.js`
`ELProvider` class. Wraps Infura JSON-RPC (`eth_blockNumber`, `eth_getBlockByNumber` with full transactions).
- `getLatestBlockNumber()` — `eth_blockNumber`
- `getBlock(n)` — `eth_getBlockByNumber` with `true` (full tx objects)
- `parseBlock(block)` — extracts `excessBlobGas`, `blobGasUsed`, filters Type 3 txs, builds flat `blobIndex`, annotates each tx with `_rollup` by looking up `tx.from` then `tx.to` in the registry

### `src/cl.js`
`CLProvider` class. Wraps any standard Ethereum Beacon API node.
- `getBlobSidecars(slot)` — `GET /eth/v1/beacon/blob_sidecars/{slot}`, returns sidecars array + timing + error

### `src/utils.js`
Pure utility functions and constants. No I/O.
- `BLOB_SIZE = 131072` — a blob is always exactly this many bytes
- `PECTRA_FORK_BLOCK = 22431084` — EIP-7691 activation block on mainnet (~May 2025)
- `computeBlobBaseFee(excessBlobGas, blockNumber)` — EIP-4844 `fakeExponential` formula; automatically picks the right `BLOB_BASE_FEE_UPDATE_FRACTION` (3338477 pre-Pectra, 5007716 post-Pectra)
- `commitmentToVersionedHash(kzgCommitment)` — `sha256(commitment)` with first byte set to `0x01`
- `countNonZeroBytes(blobHex)` — counts non-zero bytes to compute blob fullness
- `deriveSlot(timestampHex)` — `(timestamp - GENESIS_TIMESTAMP) / 12`
- `fmt(n)` — comma-formatted integer, BigInt-safe (no scientific notation)

### `registry.js`
Maps sequencer addresses to rollup names. Checked against both `tx.from` and `tx.to` — some rollups (e.g. Arbitrum) post blobs *to* their SequencerInbox contract address, not from a recognizable sequencer address. Covers: Base, OP Mainnet, Unichain, Lisk, Blast, Mode, Zora, WorldChain, Fraxtal, Metal L2, Cyber, Ink, Derive, Arbitrum One, Arbitrum Nova, zkSync Era, Starknet, Linea, Scroll, Taiko, Mantle, Polygon zkEVM.

---

## Data Sources

| Source | Layer | Endpoint | Auth |
|--------|-------|----------|------|
| Infura | Execution (EL) | `eth_getBlockByNumber` | API key in URL |
| PublicNode | Consensus (CL) | `GET /eth/v1/beacon/blob_sidecars/{slot}` | None |

**Why not Beaconcha.in for CL?** Beaconcha.in's free tier does not expose raw blob sidecar content at any endpoint. Their V1 API (`/api/v1/...`) only returns validator/slot metadata. Raw 131072-byte blob access requires a paid tier. PublicNode serves the standard Beacon API for free with ~800–3400ms response times, well within the 12-second slot window.

---

## What Infura Returns for a Block

All fields observed on mainnet (as of April 2026, post-Pectra):

| Field | Type | Notes |
|-------|------|-------|
| `number` | hex | Block number |
| `hash` | hex | Block hash |
| `parentHash` | hex | |
| `parentBeaconBlockRoot` | hex | Added in EIP-4788 (Cancun) |
| `sha3Uncles` | hex | Always `0x1dcc4...` post-merge (no uncles) |
| `miner` | address | Builder / fee recipient |
| `stateRoot` | hex | |
| `transactionsRoot` | hex | |
| `receiptsRoot` | hex | |
| `withdrawalsRoot` | hex | Added in EIP-4895 (Shanghai) |
| `requestsHash` | hex | Added in EIP-7685 (Prague/Pectra) |
| `logsBloom` | hex | 256-byte bloom filter |
| `difficulty` | hex | Always `0x0` post-merge |
| `nonce` | hex | Always `0x0000000000000000` post-merge |
| `mixHash` | hex | RANDAO reveal (repurposed post-merge) |
| `extraData` | hex | Builder tag / free bytes |
| `baseFeePerGas` | hex | EIP-1559 base fee |
| `gasLimit` | hex | |
| `gasUsed` | hex | |
| `excessBlobGas` | hex | EIP-4844: blob fee market pressure gauge |
| `blobGasUsed` | hex | EIP-4844: always `numBlobs × 131072` |
| `timestamp` | hex | Unix seconds |
| `size` | hex | Block size in bytes |
| `transactions` | array | Full tx objects when queried with `true` |
| `withdrawals` | array | Validator withdrawals (Shanghai+) |
| `uncles` | array | Always empty post-merge |

### Notable Post-Merge / Post-Cancun Fields
- `difficulty` and `nonce` are always zero — kept for ABI compatibility
- `mixHash` is now the RANDAO reveal from the CL
- `parentBeaconBlockRoot` links EL blocks to CL slots (EIP-4788)
- `requestsHash` was added in Pectra (EIP-7685) — covers EL-triggered validator requests

---

## Type 3 (Blob) Transaction Fields

A Type 3 transaction is identified by `tx.type === "0x3"`. Additional fields vs. a regular EIP-1559 tx:

| Field | Type | Notes |
|-------|------|-------|
| `type` | `"0x3"` | EIP-2718 type identifier |
| `blobVersionedHashes` | `string[]` | Array of `0x01`-prefixed KZG versioned hashes, one per blob |
| `maxFeePerBlobGas` | hex | Maximum blob base fee the sender will pay (wei) |

Everything else (`from`, `to`, `nonce`, `gas`, `value`, `maxFeePerGas`, `maxPriorityFeePerGas`, `chainId`, `accessList`, `input`) is the same as EIP-1559.

**What is NOT in the EL response:** The actual blob content (131072 bytes). The EL only holds the versioned hashes as commitments. The raw blob data lives on the CL and is pruned after ~18 days.

---

## Blob Fee Market (EIP-4844)

### `excessBlobGas`
Blob fee pressure gauge in the block header. Increases when a block uses more than the target blob count, decreases when it uses less. Drives the blob base fee.

- Pre-Pectra target: 3 blobs/block, max: 6
- Post-Pectra (EIP-7691, block 22431084+): target: 6 blobs/block, max: 9

### Blob Base Fee Formula

```js
// MIN_BLOB_BASE_FEE = 1 wei
// fraction = 3338477 (pre-Pectra) or 5007716 (post-Pectra, EIP-7691)
function fakeExponential(factor, numerator, denominator) {
  let output = 0n, numeratorAccum = factor * denominator, i = 1n
  while (numeratorAccum > 0n) {
    output += numeratorAccum
    numeratorAccum = numeratorAccum * numerator / (denominator * i)
    i++
  }
  return output / denominator
}
// blobBaseFee = fakeExponential(1n, BigInt(excessBlobGas), fraction)
```

All arithmetic is BigInt — never use floating point for this formula.

### `blobGasUsed`
Always equals `numBlobs × 131072`. If the block contains 5 blobs, `blobGasUsed = 655360`. This field can be used to cross-check the blob count.

---

## KZG Commitment → Versioned Hash Matching

How to match a CL sidecar to its EL transaction:

```js
const { createHash } = require('crypto')
function commitmentToVersionedHash(kzgCommitment) {
  const digest = createHash('sha256').update(Buffer.from(kzgCommitment.slice(2), 'hex')).digest()
  digest[0] = 0x01  // version prefix
  return '0x' + digest.toString('hex')
}
```

The CL returns sidecars in the same index order as the EL's `blobVersionedHashes` arrays (flattened across all Type 3 txs in block order). Sidecar `index` field confirms position.

---

## Phase 0 Findings

Validated against mainnet blocks in April 2026:

**EL (Infura):**
- ✅ `tx.type === "0x3"` on blob transactions
- ✅ `tx.blobVersionedHashes` is an array of hex strings
- ✅ `tx.maxFeePerBlobGas` present on all Type 3 txs
- ✅ `block.excessBlobGas` and `block.blobGasUsed` present in every post-Cancun block
- ✅ `blobGasUsed === numBlobs × 131072` always verified

**CL (PublicNode):**
- ✅ Full 131072-byte blob hex returned per sidecar
- ✅ KZG commitment → versioned hash matches EL hashes (10/10 over multiple runs)
- ✅ Sidecar fetch time ~800–3400ms (well within 12s slot)
- ✅ Sidecar index order matches EL blob index order

**Blob Content:**
- Ghost blobs observed in production (fullness < 1%, e.g. 183/131072 bytes used) — rollups paying full blob price for near-empty blobs
- Typical fullness: 20–80% depending on rollup and block

**Rollup Attribution:**
- OP Stack rollups use `tx.to = 0xff00...{chainId}` as the sequencer inbox; checking only `tx.from` misses these
- Both `tx.from` and `tx.to` must be checked against the registry
- Some blob senders are unidentified (no entry in registry) — labelled `UNKNOWN`

**Known Issue — Post-Pectra blob_base_fee:**
The computed `blob_base_fee` using the `fakeExponential` formula shows values in the billions of gwei for recent blocks, while `tx.maxFeePerBlobGas` is typically 1–100 gwei. This suggests either the `excessBlobGas` values are anomalously high post-Pectra, or there is a further protocol parameter change not yet documented. This is a Phase 0 finding to investigate in Phase 1.
