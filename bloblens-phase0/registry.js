const ROLLUP_REGISTRY = {
  // Base (chain 8453 = 0x2105)
  '0xff00000000000000000000000000000000008453': 'base',
  '0x5050f69a9786f081509234f1a7f4684b5e5b76c9': 'base',

  // OP Mainnet (chain 10 = 0xa)
  '0xff00000000000000000000000000000000000010': 'optimism',
  '0x6887246668a3b87f54deb3b94ba47a6f63f3298e': 'optimism',

  // Unichain (chain 130 = 0x82)
  '0xff00000000000000000000000000000000000082': 'unichain',
  '0x2f60a5184c63ca94f82a27100643dbabe4f3f7fd': 'unichain',

  // Lisk (chain 304 = 0x130)
  '0xff00000000000000000000000000000000000130': 'lisk',

  // Blast (chain 81457 = 0x13e31)
  '0xff00000000000000000000000000000000013e31': 'blast',
  '0x415c8893d514f9bc5211d36eeda4183226b84aa7': 'blast',

  // Mode (chain 34443 = 0x868b)
  '0xff0000000000000000000000000000000000868b': 'mode',

  // Zora (chain 7777777 = 0x76adf1)
  '0xff0000000000000000000000000000000076adf1': 'zora',
  '0x625726c858dbf78c0125436c943bf4b4be9d9033': 'zora',

  // World Chain (chain 480 = 0x1e0)
  '0xff000000000000000000000000000000000001e0': 'worldchain',

  // Fraxtal (chain 252 = 0xfc)
  '0xff000000000000000000000000000000000000fc': 'fraxtal',
  '0xc59dce3085d85b0d1a5d8ba06f0b6bca0aa2f0e6': 'fraxtal',

  // Metal L2 (chain 1750 = 0x6d6)
  '0xff000000000000000000000000000000000006d6': 'metal-l2',

  // Cyber (chain 7560 = 0x1d88)
  '0xff00000000000000000000000000000000001d88': 'cyber',

  // Ink (chain 57073 = 0xdef1)
  '0xff0000000000000000000000000000000000def1': 'ink',

  // Derive (chain 6969 = 0x1b39)
  '0xff00000000000000000000000000000000001b39': 'derive',

  // Arbitrum One — SequencerInbox
  '0x1c479675ad559dc151f6ec7ed3fbf8cee79582b6': 'arbitrum-one',
  // Arbitrum Nova — SequencerInbox
  '0x211e1c4c7f1bf5351ac850ed10fd68cffcf6c21b': 'arbitrum-nova',

  // zkSync Era
  '0xa9232040bf0e0aea2578a5b2243f2916dbfc0a69': 'zksync-era',

  // Starknet
  '0xc662c410c0ecf747543f5ba90660f6abebd9c8c4': 'starknet',

  // Linea
  '0x868d59ff9f6e9cdafc59e4c46b73a9fc23027f9b': 'linea',

  // Scroll
  '0x6774bcbd5cecef1336b5300fb5186a12ddd8b367': 'scroll',

  // Taiko
  '0x000000633b68f5d8d3a86593ebb815b4663bcbe0': 'taiko',

  // Mantle
  '0x9241bc7de3f0e75749562b0d24a990f3a657c061': 'mantle',

  // Polygon zkEVM
  '0x5132a183e9f3cb7c848b0aac5ae0c4f0491b7ab2': 'polygon-zkevm',
}

module.exports = { ROLLUP_REGISTRY }
