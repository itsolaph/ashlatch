import { createPublicClient, defineChain, http, type Address, type Hex } from 'viem';
import {
  ASHLATCH_ABI,
  ASHLATCH_ADDRESS,
  EOA_POLICY_ABI,
  ERC20_META_ABI,
  NPM_ABI,
  PQSBT_ABI,
  XLAYER_CHAIN_ID,
  XLAYER_CONTRACTS,
  XLAYER_RPC,
} from './constants';

export const xlayerChain = defineChain({
  id: XLAYER_CHAIN_ID,
  name: 'X Layer Mainnet',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: {
    default: { http: [XLAYER_RPC] },
  },
  blockExplorers: {
    default: { name: 'OKX Explorer', url: 'https://www.okx.com/web3/explorer/xlayer' },
  },
});

export const publicClient = createPublicClient({
  chain: xlayerChain,
  transport: http(XLAYER_RPC),
});

export interface NetworkTelemetry {
  blockNumber: bigint;
  gasPriceWei: bigint;
  v3TotalSupply: bigint;
  contractDeployed: boolean;
  activeLocks: bigint;
}

export interface LockRecord {
  slhPk: Hex;
  mlDsaPkHash: Hex;
  locker: Address;
  lockedAt: bigint;
  unlockTime: bigint;
  feeBps: number;
  pqVerifiedAtLock: boolean;
  active: boolean;
  token0: Address;
  token1: Address;
  poolFee: number;
}

export interface TokenMeta {
  address: Address;
  symbol: string;
  decimals: number;
}

export interface InspectedPosition {
  tokenId: bigint;
  owner: Address;
  token0: TokenMeta;
  token1: TokenMeta;
  poolFee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  tokensOwed0: bigint;
  tokensOwed1: bigint;
  lock: LockRecord | null;
  nonce: bigint;
  isLockedInAshlatch: boolean;
}

const KNOWN_TOKENS: Record<string, { symbol: string; decimals: number }> = {
  '0x4ae46a509f6b1d9056937ba4500cb143933d2dc8': { symbol: 'USDG', decimals: 6 },
  '0x779ded0c9e1022225f8e0630b35a9b54be713736': { symbol: 'USDT0', decimals: 6 },
  '0xb6ceceab302e2e4948951ee7843fc24e92933061': { symbol: 'USDC', decimals: 6 },
  '0xe538905cf8410324e03a5a23c1c177a474d59b2b': { symbol: 'WOKB', decimals: 18 },
  '0x74b7f16337b8972027f6196a17a631ac6de26d22': { symbol: 'USDC.e', decimals: 6 },
};

export async function getTokenMeta(address: Address): Promise<TokenMeta> {
  const known = KNOWN_TOKENS[address.toLowerCase()];
  if (known) return { address, ...known };
  try {
    const [symbol, decimals] = await Promise.all([
      publicClient.readContract({ address, abi: ERC20_META_ABI, functionName: 'symbol' }),
      publicClient.readContract({ address, abi: ERC20_META_ABI, functionName: 'decimals' }),
    ]);
    return { address, symbol, decimals };
  } catch {
    return { address, symbol: `${address.slice(0, 6)}…`, decimals: 18 };
  }
}

export async function fetchNetworkTelemetry(): Promise<NetworkTelemetry> {
  const [blockNumber, gasPriceWei, v3TotalSupply, code] = await Promise.all([
    publicClient.getBlockNumber(),
    publicClient.getGasPrice(),
    publicClient.readContract({
      address: XLAYER_CONTRACTS.positionManager,
      abi: NPM_ABI,
      functionName: 'totalSupply',
    }),
    publicClient.getCode({ address: ASHLATCH_ADDRESS }),
  ]);

  const contractDeployed = Boolean(code && code !== '0x');
  let activeLocks = 0n;
  if (contractDeployed) {
    try {
      activeLocks = await publicClient.readContract({
        address: ASHLATCH_ADDRESS,
        abi: ASHLATCH_ABI,
        functionName: 'activeLockCount',
      });
    } catch {
      activeLocks = 0n;
    }
  }

  return { blockNumber, gasPriceWei, v3TotalSupply, contractDeployed, activeLocks };
}

export async function fetchActiveLockedPositions(limit = 20): Promise<InspectedPosition[]> {
  const code = await publicClient.getCode({ address: ASHLATCH_ADDRESS });
  if (!code || code === '0x') return [];
  const [ids] = await publicClient.readContract({
    address: ASHLATCH_ADDRESS,
    abi: ASHLATCH_ABI,
    functionName: 'getActiveTokenIds',
    args: [0n, BigInt(limit)],
  });
  const out = await Promise.all(ids.map((id) => inspectPosition(id, true)));
  return out;
}

export async function inspectPosition(tokenId: bigint, contractDeployed?: boolean): Promise<InspectedPosition> {
  const deployed =
    contractDeployed !== undefined
      ? contractDeployed
      : Boolean((await publicClient.getCode({ address: ASHLATCH_ADDRESS }))?.length ?? 0 > 2);

  const [pos, owner] = await Promise.all([
    publicClient.readContract({
      address: XLAYER_CONTRACTS.positionManager,
      abi: NPM_ABI,
      functionName: 'positions',
      args: [tokenId],
    }),
    publicClient.readContract({
      address: XLAYER_CONTRACTS.positionManager,
      abi: NPM_ABI,
      functionName: 'ownerOf',
      args: [tokenId],
    }),
  ]);

  const [token0, token1] = await Promise.all([getTokenMeta(pos[2]), getTokenMeta(pos[3])]);

  let lock: LockRecord | null = null;
  let nonce = 0n;
  if (deployed) {
    try {
      const [lk, nc] = await Promise.all([
        publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'getLock',
          args: [tokenId],
        }),
        publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'nonces',
          args: [tokenId],
        }),
      ]);
      nonce = nc;
      if (lk.active) {
        lock = {
          slhPk: lk.slhPk,
          mlDsaPkHash: lk.mlDsaPkHash,
          locker: lk.locker,
          lockedAt: lk.lockedAt,
          unlockTime: lk.unlockTime,
          feeBps: Number(lk.feeBps),
          pqVerifiedAtLock: lk.pqVerifiedAtLock,
          active: lk.active,
          token0: lk.token0,
          token1: lk.token1,
          poolFee: Number(lk.poolFee),
        };
      }
    } catch {
      lock = null;
    }
  }

  return {
    tokenId,
    owner,
    token0,
    token1,
    poolFee: Number(pos[4]),
    tickLower: Number(pos[5]),
    tickUpper: Number(pos[6]),
    liquidity: pos[7],
    tokensOwed0: pos[10],
    tokensOwed1: pos[11],
    lock,
    nonce,
    isLockedInAshlatch: Boolean(lock?.active && owner.toLowerCase() === ASHLATCH_ADDRESS.toLowerCase()),
  };
}

export interface WalletPqStatus {
  address: Address;
  pqsbtBalance: bigint;
  eoaSignDisabled: boolean;
  applicableFeeBps: number;
}

export async function inspectWalletPqStatus(address: Address): Promise<WalletPqStatus> {
  const [pqsbtBalance, eoaSignDisabled] = await Promise.all([
    publicClient
      .readContract({
        address: XLAYER_CONTRACTS.pqsbt,
        abi: PQSBT_ABI,
        functionName: 'balanceOf',
        args: [address],
      })
      .catch(() => 0n),
    publicClient
      .readContract({
        address: XLAYER_CONTRACTS.eoaPolicy,
        abi: EOA_POLICY_ABI,
        functionName: 'isEoaSignDisabled',
        args: [address],
      })
      .catch(() => false),
  ]);

  const pqVerified = pqsbtBalance > 0n || eoaSignDisabled;
  return {
    address,
    pqsbtBalance,
    eoaSignDisabled,
    applicableFeeBps: pqVerified ? 250 : 500,
  };
}

export function formatTokenUnits(raw: bigint, decimals: number, maxFrac = 6): string {
  if (raw === 0n) return '0';
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(decimals, '0').slice(0, maxFrac).replace(/0+$/, '');
  return frac ? `${whole.toLocaleString()}.${frac}` : whole.toLocaleString();
}

export function shortHex(hex: string, head = 6, tail = 4): string {
  if (hex.length <= head + tail + 2) return hex;
  return `${hex.slice(0, head + 2)}…${hex.slice(-tail)}`;
}
