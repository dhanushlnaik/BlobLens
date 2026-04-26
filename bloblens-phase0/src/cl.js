const axios = require('axios')

// Generic Consensus Layer provider — any node that serves the standard Ethereum Beacon API.
// Endpoint: GET /eth/v1/beacon/blob_sidecars/{slot}
class CLProvider {
  constructor(baseUrl, name) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.name = name || baseUrl.replace('https://', '').split('/')[0]
  }

  async getBlobSidecars(slot) {
    const url = `${this.baseUrl}/eth/v1/beacon/blob_sidecars/${slot}`
    const t0 = Date.now()
    try {
      const res = await axios.get(url, { timeout: 30000 })
      return {
        sidecars: res.data.data || [],
        elapsedMs: Date.now() - t0,
        error: null,
        source: this.name,
      }
    } catch (err) {
      const status = err.response?.status ? ` (HTTP ${err.response.status})` : ''
      return {
        sidecars: [],
        elapsedMs: Date.now() - t0,
        error: err.message + status,
        source: this.name,
      }
    }
  }
}

module.exports = { CLProvider }
