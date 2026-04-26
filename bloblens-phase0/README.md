# BlobLens — Phase 0

A diagnostic script that pulls raw Ethereum blob data from two sources and prints everything out. No database, no server — just API calls and printed findings.

---

## What it does

When you run `node index.js`, it:

1. Fetches the latest block from Infura
2. Scans backwards until it finds a block with blob transactions (Type 3)
3. Prints every field in the block header, each blob transaction, and a summary
4. Saves the full raw block as `block_{number}.json`

---

## Setup

```bash
cp .env.example .env
# Add your Infura project URL to INFURA_URL

npm install
node index.js
```

To analyze a specific block:

```bash
TARGET_BLOCK=22500000 node index.js
```

`TARGET_BLOCK` is optional. If not set, starts from `latest - 5`. The script scans back up to 50 blocks to find one with blob transactions.

---

## What is a blob transaction?

EIP-4844 (Cancun upgrade, March 2024) introduced **blob transactions** (Type 3). Rollups use them to post batched transaction data to Ethereum cheaply.

Key facts:
- A blob is always exactly **131,072 bytes**, priced as one unit regardless of how full it is
- The actual blob content lives on the **consensus layer** and is deleted after ~18 days
- The execution layer only stores a short **versioned hash** of each blob — not the content
- Blob fees are separate from gas fees and follow their own market (`excessBlobGas`)

---

## Data Sources

### Infura — Execution Layer (EL)

Infura serves the standard Ethereum JSON-RPC API. This is where block headers and transactions live.

**Call used:** `eth_getBlockByNumber` with full transaction objects

**What it returns for blob transactions:**
- `tx.type === "0x3"` — identifies it as a blob transaction
- `tx.blobVersionedHashes` — array of short commitments, one per blob (not the blob itself)
- `tx.maxFeePerBlobGas` — max price the sender will pay per blob

**What it does NOT return:** the actual blob content. That only exists on the consensus layer.

**Block header fields added by EIP-4844:**
- `excessBlobGas` — how much blob gas has been used above the target recently; drives blob pricing
- `blobGasUsed` — always `numBlobs × 131072`; useful to verify blob count

### PublicNode — Consensus Layer (CL)

PublicNode serves the standard Ethereum Beacon API for free. This is where raw blob content lives.

**Call used:** `GET /eth/v1/beacon/blob_sidecars/{slot}`

**What it returns per blob:**
- `blob` — full 131,072-byte hex string
- `kzg_commitment` — 48-byte commitment matching the EL's versioned hash
- `index` — position in the block (matches EL blob order)

**Response time observed:** ~800–3400ms, well within the 12-second slot window.

> Beaconcha.in was evaluated as a second CL source but their free tier does not expose raw blob content. Dropped.

---

## How blobs are matched between EL and CL

The EL stores `blobVersionedHashes`. The CL stores `kzg_commitment`. They refer to the same blob.

To verify they match:

```
versionedHash = sha256(kzg_commitment), with first byte replaced by 0x01
```

The script does this check automatically in `compare.js`. In `index.js` you see the EL side only.

---

## Block Header Fields (what Infura returns)

| Field | Notes |
|-------|-------|
| `number`, `hash`, `parentHash` | Standard chain fields |
| `timestamp` | Unix seconds |
| `miner` | Builder / fee recipient address |
| `baseFeePerGas` | EIP-1559 base fee |
| `gasLimit`, `gasUsed` | Standard gas accounting |
| `excessBlobGas` | Blob fee market pressure (EIP-4844) |
| `blobGasUsed` | Always `numBlobs × 131072` (EIP-4844) |
| `stateRoot`, `receiptsRoot`, `transactionsRoot` | Merkle roots |
| `withdrawalsRoot` | Added in Shanghai (EIP-4895) |
| `parentBeaconBlockRoot` | Links EL block to CL slot (EIP-4788, Cancun) |
| `requestsHash` | Validator requests hash (EIP-7685, Pectra) |
| `logsBloom` | 256-byte bloom filter for log search |
| `mixHash` | RANDAO reveal from CL (repurposed post-merge) |
| `nonce` | Always `0x000...0` post-merge |
| `difficulty` | Always `0x0` post-merge |
| `extraData` | Builder tag or free bytes |
| `size` | Block size in bytes |
| `withdrawals` | Validator withdrawal list |
| `uncles` | Always empty post-merge |

---

## Blob Fee Market

The blob base fee is computed from `excessBlobGas` using an exponential formula:

```
blobBaseFee = fakeExponential(1, excessBlobGas, FRACTION)
```

The `FRACTION` constant changed with the **Pectra upgrade** (block 22,431,084, ~May 2025):

| Period | Blob target | FRACTION |
|--------|-------------|----------|
| Cancun → Pectra | 3 blobs/block | 3,338,477 |
| Pectra+ | 6 blobs/block | 5,007,716 |

The script auto-detects which formula to use based on block number.

---

## Rollup Attribution

Each blob transaction is tagged with a rollup name by looking up `tx.from` and `tx.to` against a registry of known sequencer addresses.

Why check `tx.to`? OP Stack rollups (Base, Optimism, etc.) post blobs *to* a system contract address (`0xff00...{chainId}`), so `tx.from` alone is not enough.

If an address isn't in the registry, the rollup shows as `UNKNOWN`.

---

## Output Files

| File | Description |
|------|-------------|
| `block_{number}.json` | Full raw block JSON as returned by Infura |

---

## Codebase

| File | What it does |
|------|--------------|
| `index.js` | Main script — EL dump, prints all fields, saves JSON |
| `compare.js` | Extended script — adds CL sidecar fetch and cross-validation |
| `src/el.js` | Infura JSON-RPC wrapper (`getBlock`, `parseBlock`) |
| `src/cl.js` | Beacon API wrapper (`getBlobSidecars`) |
| `src/utils.js` | Pure functions: fee formula, KZG hashing, slot derivation, formatting |
| `registry.js` | Address → rollup name map |
