import type { Address } from 'viem';

export const XLAYER_CHAIN_ID = 196;
export const XLAYER_RPC = 'https://rpc.xlayer.tech';
export const XLAYER_EXPLORER = 'https://www.okx.com/web3/explorer/xlayer';

// Deterministic mainnet address from nonce-0 deployer (overridable via VITE_ASHLATCH_ADDRESS)
export const ASHLATCH_ADDRESS = (
  (import.meta.env.VITE_ASHLATCH_ADDRESS as Address | undefined) ||
  '0x63A8DC78D2cF4b1740C8718D79773F37139CB45C'
) as Address;

export const XLAYER_CONTRACTS = {
  mlDsaPrecompile: '0x786C617965720000000000000000000000000100' as Address,
  slhDsaPrecompile: '0x786C617965720000000000000000000000000101' as Address,
  positionManager: '0x315e413A11AB0df498eF83873012430ca36638Ae' as Address,
  uniswapV3Factory: '0x4B2ab38DBF28D31D467aA8993f6c2585981D6804' as Address,
  swapRouter02: '0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA' as Address,
  eoaPolicy: '0x97cfA1F04861fEC1d3093Caae908261Fbe4e61Ae' as Address,
  pqsbt: '0xb6cFCEf7BFA347e9976d2a22Eec6b8E48002Db04' as Address,
  usdg: '0x4ae46a509F6b1D9056937BA4500cb143933D2dc8' as Address,
  usdt0: '0x779Ded0c9e1022225f8E0630b35a9b54bE713736' as Address,
  usdc: '0xB6CEceAB302E2E4948951eE7843FC24E92933061' as Address,
  wokb: '0xe538905cf8410324e03A5A23C1c177a474D59b2b' as Address,
} as const;

export const ASHLATCH_ABI = [
  {
    type: 'function',
    name: 'activeLockCount',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'getActiveTokenIds',
    stateMutability: 'view',
    inputs: [
      { name: 'offset', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
    outputs: [
      { name: 'ids', type: 'uint256[]' },
      { name: 'total', type: 'uint256' },
    ],
  },
  {
    type: 'function',
    name: 'getLock',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [
      {
        type: 'tuple',
        components: [
          { name: 'slhPk', type: 'bytes32' },
          { name: 'mlDsaPkHash', type: 'bytes32' },
          { name: 'locker', type: 'address' },
          { name: 'lockedAt', type: 'uint64' },
          { name: 'unlockTime', type: 'uint64' },
          { name: 'feeBps', type: 'uint16' },
          { name: 'pqVerifiedAtLock', type: 'bool' },
          { name: 'active', type: 'bool' },
          { name: 'token0', type: 'address' },
          { name: 'token1', type: 'address' },
          { name: 'poolFee', type: 'uint24' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'nonces',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ type: 'uint64' }],
  },
  {
    type: 'function',
    name: 'getCreatorPqStatus',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [
      { name: 'hasPqsbt', type: 'bool' },
      { name: 'eoaSignDisabled', type: 'bool' },
      { name: 'applicableFeeBps', type: 'uint16' },
    ],
  },
  {
    type: 'function',
    name: 'lockDigest',
    stateMutability: 'view',
    inputs: [
      { name: 'locker', type: 'address' },
      { name: 'tokenId', type: 'uint256' },
      { name: 'unlockTime', type: 'uint64' },
      { name: 'slhPk', type: 'bytes32' },
      { name: 'mlDsaPkHash', type: 'bytes32' },
      { name: 'nonce', type: 'uint64' },
      { name: 'deadline', type: 'uint64' },
    ],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'harvestDigest',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'amount0Max', type: 'uint128' },
      { name: 'amount1Max', type: 'uint128' },
      { name: 'nonce', type: 'uint64' },
      { name: 'deadline', type: 'uint64' },
    ],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'rotateDigest',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'newMlDsaPkHash', type: 'bytes32' },
      { name: 'nonce', type: 'uint64' },
      { name: 'deadline', type: 'uint64' },
    ],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'extendDigest',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'newUnlockTime', type: 'uint64' },
      { name: 'nonce', type: 'uint64' },
      { name: 'deadline', type: 'uint64' },
    ],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'burnForeverDigest',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'nonce', type: 'uint64' },
      { name: 'deadline', type: 'uint64' },
    ],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'withdrawDigest',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'nonce', type: 'uint64' },
      { name: 'deadline', type: 'uint64' },
    ],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'lock',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'unlockTime', type: 'uint64' },
      { name: 'slhPk', type: 'bytes32' },
      { name: 'mlDsaPkHash', type: 'bytes32' },
      { name: 'deadline', type: 'uint64' },
      { name: 'slhPopSig', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'harvest',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'amount0Max', type: 'uint128' },
      { name: 'amount1Max', type: 'uint128' },
      { name: 'deadline', type: 'uint64' },
      { name: 'mlDsaPk', type: 'bytes' },
      { name: 'mlDsaSig', type: 'bytes' },
    ],
    outputs: [
      { name: 'payout0', type: 'uint256' },
      { name: 'payout1', type: 'uint256' },
    ],
  },
  {
    type: 'function',
    name: 'rotateHarvestKey',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'newMlDsaPkHash', type: 'bytes32' },
      { name: 'deadline', type: 'uint64' },
      { name: 'slhSig', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'extendLock',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'newUnlockTime', type: 'uint64' },
      { name: 'deadline', type: 'uint64' },
      { name: 'slhSig', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'burnForever',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'deadline', type: 'uint64' },
      { name: 'slhSig', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'withdraw',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'deadline', type: 'uint64' },
      { name: 'slhSig', type: 'bytes' },
    ],
    outputs: [],
  },
] as const;

export const NPM_ABI = [
  {
    type: 'function',
    name: 'totalSupply',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'ownerOf',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'getApproved',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'tokenId', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'positions',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [
      { name: 'nonce', type: 'uint96' },
      { name: 'operator', type: 'address' },
      { name: 'token0', type: 'address' },
      { name: 'token1', type: 'address' },
      { name: 'fee', type: 'uint24' },
      { name: 'tickLower', type: 'int24' },
      { name: 'tickUpper', type: 'int24' },
      { name: 'liquidity', type: 'uint128' },
      { name: 'feeGrowthInside0LastX128', type: 'uint256' },
      { name: 'feeGrowthInside1LastX128', type: 'uint256' },
      { name: 'tokensOwed0', type: 'uint128' },
      { name: 'tokensOwed1', type: 'uint128' },
    ],
  },
] as const;

export const ERC20_META_ABI = [
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
] as const;

export const EOA_POLICY_ABI = [
  {
    type: 'function',
    name: 'isEoaSignDisabled',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ type: 'bool' }],
  },
] as const;

export const PQSBT_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'owner', type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
] as const;
