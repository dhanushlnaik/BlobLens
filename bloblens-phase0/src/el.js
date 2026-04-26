const axios = require('axios')
const { ROLLUP_REGISTRY } = require('../registry')

class ELProvider {
  constructor(rpcUrl) {
    this.rpcUrl = rpcUrl
  }

  async _rpc(method, params) {
    const res = await axios.post(
      this.rpcUrl,
      { jsonrpc: '2.0', id: 1, method, params },
      { timeout: 30000 }
    )
    if (res.data.error) throw new Error(`RPC ${method}: ${JSON.stringify(res.data.error)}`)
    return res.data.result
  }

  async getLatestBlockNumber() {
    const hex = await this._rpc('eth_blockNumber', [])
    return parseInt(hex, 16)
  }

  async getBlock(blockNumber) {
    const tag = '0x' + blockNumber.toString(16)
    return this._rpc('eth_getBlockByNumber', [tag, true])
  }

  // Returns parsed block fields and the flat ordered list of blob entries.
  parseBlock(block) {
    const blockNumber  = parseInt(block.number, 16)
    const timestamp    = parseInt(block.timestamp, 16)
    const excessBlobGas = block.excessBlobGas != null ? parseInt(block.excessBlobGas, 16) : null
    const blobGasUsed   = block.blobGasUsed   != null ? parseInt(block.blobGasUsed, 16)   : null

    const blobTxs = (block.transactions || []).filter(tx => tx.type === '0x3')

    // Flat ordered blob index: [{tx, versionedHash}], same order as CL sidecars
    const blobIndex = []
    for (const tx of blobTxs) {
      for (const hash of (tx.blobVersionedHashes || [])) {
        blobIndex.push({ tx, versionedHash: hash })
      }
    }

    // Annotate each tx with its rollup name — check from first, then to (e.g. Arbitrum SequencerInbox)
    for (const tx of blobTxs) {
      tx._rollup = (
        ROLLUP_REGISTRY[tx.from?.toLowerCase()] ||
        ROLLUP_REGISTRY[tx.to?.toLowerCase()] ||
        'unknown'
      ).toUpperCase()
    }

    return { blockNumber, timestamp, excessBlobGas, blobGasUsed, blobTxs, blobIndex }
  }
}

module.exports = { ELProvider }
