import {
  createPublicClient,
  createWalletClient,
  decodeFunctionResult,
  defineChain,
  encodeFunctionData,
  http,
  isAddress,
  isHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const RPC_URL = process.env.XLAYER_RPC || 'https://rpc.xlayer.tech';
const ASHLATCH_ADDRESS = process.env.ASHLATCH_ADDRESS || '0x63A8DC78D2cF4b1740C8718D79773F37139CB45C';
const MAX_RELAY_GAS = BigInt(process.env.MAX_RELAY_GAS || '1200000');
const MAX_GAS_PRICE_WEI = BigInt(process.env.MAX_GAS_PRICE_WEI || '5000000000'); // 5 gwei ceiling
const MIN_RELAYER_RESERVE_WEI = BigInt(process.env.MIN_RELAYER_RESERVE_WEI || '5000000000000000'); // 0.005 OKB
const MIN_HARVEST_PAYOUT_RAW = BigInt(process.env.MIN_HARVEST_PAYOUT_RAW || '1000'); // blocks 1-wei dust harvests
const MAX_DAILY_RELAYS = Number(process.env.MAX_DAILY_RELAYS || '25');
const MAX_DAILY_SPEND_WEI = BigInt(process.env.MAX_DAILY_SPEND_WEI || '5000000000000000'); // 0.005 OKB/day
const ALLOW_COLD_RELAY = process.env.ALLOW_COLD_RELAY === '1';
// Fail-closed allowlist by default on stateless serverless instances (prevents cross-instance drain)
const DEFAULT_SERVERLESS_ALLOWLIST = process.env.ALLOW_PUBLIC_SERVERLESS_RELAY === '1' ? '' : '104928,104929';
const ALLOWLIST_TOKEN_IDS = new Set(
  (process.env.RELAY_ALLOWLIST_TOKEN_IDS ?? DEFAULT_SERVERLESS_ALLOWLIST)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

const xlayer = defineChain({
  id: 196,
  name: 'X Layer Mainnet',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

const ASHLATCH_RELAY_ABI = [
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
];

// Per-warm-instance deduplication, rate limit, and daily spend cap
const inFlightTokens = new Set();
const tokenHits = new Map();
let dailyState = { day: new Date().toISOString().slice(0, 10), count: 0, spendWei: 0n };
let sendChain = Promise.resolve();

function isTokenOverLimit(tokenIdStr) {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  for (const [k, v] of tokenHits.entries()) {
    const fresh = v.filter((t) => now - t < windowMs);
    if (fresh.length === 0) tokenHits.delete(k);
    else tokenHits.set(k, fresh);
  }
  const list = tokenHits.get(tokenIdStr) || [];
  return list.length >= 4;
}

function recordTokenHit(tokenIdStr) {
  const now = Date.now();
  const list = (tokenHits.get(tokenIdStr) || []).filter((t) => now - t < 60 * 60 * 1000);
  list.push(now);
  tokenHits.set(tokenIdStr, list);
}

function refreshDailyBudget() {
  const today = new Date().toISOString().slice(0, 10);
  if (dailyState.day !== today) {
    dailyState = { day: today, count: 0, spendWei: 0n };
  }
}

function enqueueSend(fn) {
  const next = sendChain.then(fn, fn);
  sendChain = next.catch(() => {});
  return next;
}

function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function encodeAction(body) {
  const { action } = body;
  const tokenIdStr = String(body.tokenId ?? '');
  if (!/^\d+$/.test(tokenIdStr)) throw new Error('Invalid tokenId');
  const tokenId = BigInt(tokenIdStr);

  if (ALLOWLIST_TOKEN_IDS.size > 0 && !ALLOWLIST_TOKEN_IDS.has(tokenIdStr)) {
    throw new Error('This tokenId is not allowlisted for sponsored relay. Submit directly via your wallet.');
  }

  if (action === 'harvest') {
    if (!isAddress(body.recipient) || !isHex(body.mlDsaPk) || !isHex(body.mlDsaSig)) {
      throw new Error('Invalid harvest arguments');
    }
    return {
      action,
      tokenIdStr,
      data: encodeFunctionData({
        abi: ASHLATCH_RELAY_ABI,
        functionName: 'harvest',
        args: [
          tokenId,
          body.recipient,
          BigInt(body.amount0Max),
          BigInt(body.amount1Max),
          BigInt(body.deadline),
          body.mlDsaPk,
          body.mlDsaSig,
        ],
      }),
    };
  }

  if (!ALLOW_COLD_RELAY && !ALLOWLIST_TOKEN_IDS.has(tokenIdStr)) {
    throw new Error(
      `Public gasless sponsor only covers fee-bearing harvest() calls. Broadcast ${String(action)} directly via your wallet.`,
    );
  }

  if (action === 'rotateHarvestKey') {
    if (!isHex(body.newMlDsaPkHash) || !isHex(body.slhSig)) throw new Error('Invalid rotate arguments');
    return {
      action,
      tokenIdStr,
      data: encodeFunctionData({
        abi: ASHLATCH_RELAY_ABI,
        functionName: 'rotateHarvestKey',
        args: [tokenId, body.newMlDsaPkHash, BigInt(body.deadline), body.slhSig],
      }),
    };
  }
  if (action === 'extendLock') {
    if (!isHex(body.slhSig)) throw new Error('Invalid extend arguments');
    return {
      action,
      tokenIdStr,
      data: encodeFunctionData({
        abi: ASHLATCH_RELAY_ABI,
        functionName: 'extendLock',
        args: [tokenId, BigInt(body.newUnlockTime), BigInt(body.deadline), body.slhSig],
      }),
    };
  }
  if (action === 'burnForever') {
    if (!isHex(body.slhSig)) throw new Error('Invalid burnForever arguments');
    return {
      action,
      tokenIdStr,
      data: encodeFunctionData({
        abi: ASHLATCH_RELAY_ABI,
        functionName: 'burnForever',
        args: [tokenId, BigInt(body.deadline), body.slhSig],
      }),
    };
  }
  if (action === 'withdraw') {
    if (!isAddress(body.recipient) || !isHex(body.slhSig)) throw new Error('Invalid withdraw arguments');
    return {
      action,
      tokenIdStr,
      data: encodeFunctionData({
        abi: ASHLATCH_RELAY_ABI,
        functionName: 'withdraw',
        args: [tokenId, body.recipient, BigInt(body.deadline), body.slhSig],
      }),
    };
  }
  throw new Error(`Unsupported relay action: ${String(action)}`);
}

export default async (req) => {
  try {
    let url;
    try {
      url = new URL(req.url);
    } catch {
      return jsonRes({ error: 'Malformed request URL' }, 400);
    }

    const cleanPath = url.pathname
      .replace(/^\/\.netlify\/functions\/api/, '')
      .replace(/^\/api/, '')
      .replace(/(\/index)?\.html?$/, '');

    const publicClient = createPublicClient({ chain: xlayer, transport: http(RPC_URL) });
    const pk = process.env.RELAYER_PRIVATE_KEY || '';
    const relayerAccount = pk && isHex(pk) ? privateKeyToAccount(pk) : null;

    if (req.method === 'GET' && (cleanPath === '/health' || cleanPath === '' || cleanPath === '/')) {
      const [code, bal] = await Promise.all([
        publicClient.getCode({ address: ASHLATCH_ADDRESS }).catch(() => '0x'),
        relayerAccount ? publicClient.getBalance({ address: relayerAccount.address }).catch(() => 0n) : Promise.resolve(0n),
      ]);
      return jsonRes({
        ok: true,
        chainId: 196,
        contract: ASHLATCH_ADDRESS,
        contractDeployed: Boolean(code && code !== '0x'),
        relayerReady: Boolean(relayerAccount),
        relayerAddress: relayerAccount?.address || null,
        relayerBalanceWei: bal.toString(),
        relayPolicy: ALLOW_COLD_RELAY ? 'all-actions-rate-limited' : 'fee-bearing-harvest-only',
      });
    }

    if (req.method === 'POST' && cleanPath === '/relay') {
      if (!relayerAccount) {
        return jsonRes({ error: 'Relayer not configured' }, 503);
      }

      let tokenIdStr = null;
      let acquiredFlight = false;
      try {
        const body = await req.json();
        const encoded = encodeAction(body);
        tokenIdStr = encoded.tokenIdStr;

        if (isTokenOverLimit(tokenIdStr)) {
          return jsonRes({ error: 'Per-position relay quota exceeded (4/hour). Submit directly via wallet.' }, 429);
        }
        if (inFlightTokens.has(tokenIdStr)) {
          return jsonRes({ error: 'A relay for this tokenId is already in flight.' }, 409);
        }
        inFlightTokens.add(tokenIdStr);
        acquiredFlight = true;

        const result = await enqueueSend(async () => {
          refreshDailyBudget();
          if (dailyState.count >= MAX_DAILY_RELAYS || dailyState.spendWei >= MAX_DAILY_SPEND_WEI) {
            throw Object.assign(new Error('Daily sponsored relay budget reached. Submit directly via wallet.'), { httpStatus: 429 });
          }

          const [relayerBal, gasPrice] = await Promise.all([
            publicClient.getBalance({ address: relayerAccount.address }),
            publicClient.getGasPrice(),
          ]);
          if (relayerBal < MIN_RELAYER_RESERVE_WEI) {
            throw Object.assign(new Error('Relayer reserve floor reached. Submit directly via wallet.'), { httpStatus: 503 });
          }
          if (gasPrice > MAX_GAS_PRICE_WEI) {
            throw Object.assign(new Error('Network gas price exceeds sponsor ceiling. Try again shortly.'), { httpStatus: 503 });
          }

          // Dry-run eth_call simulation first so invalid PQ signatures never spend gas
          const sim = await publicClient.call({
            account: relayerAccount.address,
            to: ASHLATCH_ADDRESS,
            data: encoded.data,
          });

          if (encoded.action === 'harvest') {
            const [payout0, payout1] = decodeFunctionResult({
              abi: ASHLATCH_RELAY_ABI,
              functionName: 'harvest',
              data: sim.data || '0x',
            });
            if (payout0 < MIN_HARVEST_PAYOUT_RAW && payout1 < MIN_HARVEST_PAYOUT_RAW) {
              throw Object.assign(
                new Error(`Accrued harvest payout below minimum sponsored threshold (${MIN_HARVEST_PAYOUT_RAW.toString()} raw units).`),
                { httpStatus: 400 },
              );
            }
          }

          // Count per-position quota only AFTER cryptographic PQ signature simulation succeeds
          recordTokenHit(tokenIdStr);

          const gas = await publicClient.estimateGas({
            account: relayerAccount.address,
            to: ASHLATCH_ADDRESS,
            data: encoded.data,
          });
          if (gas > MAX_RELAY_GAS) {
            throw Object.assign(new Error(`Estimated gas ${gas.toString()} exceeds limit.`), { httpStatus: 400 });
          }

          const estCostWei = ((gas * 120n) / 100n) * gasPrice;
          if (dailyState.spendWei + estCostWei > MAX_DAILY_SPEND_WEI) {
            throw Object.assign(new Error('Daily sponsored gas budget reached. Submit directly via wallet.'), { httpStatus: 429 });
          }

          const walletClient = createWalletClient({ account: relayerAccount, chain: xlayer, transport: http(RPC_URL) });
          const nonce = await publicClient.getTransactionCount({ address: relayerAccount.address, blockTag: 'pending' });
          const txHash = await walletClient.sendTransaction({
            to: ASHLATCH_ADDRESS,
            data: encoded.data,
            nonce,
            gas: (gas * 120n) / 100n,
          });
          const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
          dailyState.count += 1;
          dailyState.spendWei += receipt.gasUsed * (receipt.effectiveGasPrice || gasPrice);

          if (receipt.status !== 'success') {
            throw Object.assign(new Error(`Relayed transaction reverted on-chain (${txHash}).`), { httpStatus: 500 });
          }

          return {
            txHash,
            status: receipt.status,
            gasUsed: receipt.gasUsed.toString(),
            explorerUrl: `https://www.okx.com/web3/explorer/xlayer/tx/${txHash}`,
          };
        });

        return jsonRes(result, 200);
      } catch (err) {
        const status = Number(err?.httpStatus) || 400;
        return jsonRes({ error: err?.shortMessage || err?.message || 'Relay failed' }, status);
      } finally {
        if (acquiredFlight && tokenIdStr !== null) inFlightTokens.delete(tokenIdStr);
      }
    }

    return jsonRes({ error: 'Not found' }, 404);
  } catch {
    return jsonRes({ error: 'Internal server error' }, 500);
  }
};

export const config = {
  path: ['/api/*'],
};
