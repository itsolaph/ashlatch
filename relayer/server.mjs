import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  decodeFunctionResult,
  defineChain,
  encodeFunctionData,
  http as viemHttp,
  isAddress,
  isHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../web/dist');

const PORT = Number(process.env.PORT || 8787);
const RPC_URL = process.env.XLAYER_RPC || 'https://rpc.xlayer.tech';
const ASHLATCH_ADDRESS = process.env.ASHLATCH_ADDRESS || '0x63A8DC78D2cF4b1740C8718D79773F37139CB45C';
const RELAYER_PK = process.env.RELAYER_PRIVATE_KEY || process.env.BURNER_PRIVATE_KEY || '';
const MAX_RELAY_GAS = BigInt(process.env.MAX_RELAY_GAS || '1200000');
const MAX_GAS_PRICE_WEI = BigInt(process.env.MAX_GAS_PRICE_WEI || '5000000000'); // 5 gwei ceiling
const MIN_RELAYER_RESERVE_WEI = BigInt(process.env.MIN_RELAYER_RESERVE_WEI || '5000000000000000'); // 0.005 OKB
const MIN_HARVEST_PAYOUT_RAW = BigInt(process.env.MIN_HARVEST_PAYOUT_RAW || '1000'); // blocks 1-wei dust harvests
const MAX_DAILY_RELAYS = Number(process.env.MAX_DAILY_RELAYS || '25');
const MAX_DAILY_SPEND_WEI = BigInt(process.env.MAX_DAILY_SPEND_WEI || '5000000000000000'); // 0.005 OKB/day
const ALLOW_COLD_RELAY = process.env.ALLOW_COLD_RELAY === '1';
const TRUST_CF_PROXY = process.env.TRUST_CF_PROXY === '1';
const ALLOWLIST_TOKEN_IDS = new Set(
  (process.env.RELAY_ALLOWLIST_TOKEN_IDS || '')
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

const publicClient = createPublicClient({ chain: xlayer, transport: viemHttp(RPC_URL) });
const relayerAccount = RELAYER_PK && isHex(RELAYER_PK) ? privateKeyToAccount(RELAYER_PK) : null;
const walletClient = relayerAccount
  ? createWalletClient({ account: relayerAccount, chain: xlayer, transport: viemHttp(RPC_URL) })
  : null;

// Bounded rate-limit tables with automatic eviction
const MAX_TRACKED_KEYS = 2000;
const ipHits = new Map();
const tokenHits = new Map();
const inFlightTokens = new Set();
let dailyState = { day: new Date().toISOString().slice(0, 10), count: 0, spendWei: 0n };
let sendChain = Promise.resolve();

function pruneMap(map, windowMs, now) {
  for (const [key, list] of map.entries()) {
    const fresh = list.filter((t) => now - t < windowMs);
    if (fresh.length === 0) map.delete(key);
    else map.set(key, fresh);
  }
  while (map.size > MAX_TRACKED_KEYS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function isWindowOverLimit(map, key, limit, windowMs) {
  const now = Date.now();
  pruneMap(map, windowMs, now);
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  return list.length >= limit;
}

function recordWindowHit(map, key, windowMs) {
  const now = Date.now();
  pruneMap(map, windowMs, now);
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  map.set(key, list);
}

function checkWindowLimit(map, key, limit, windowMs) {
  if (isWindowOverLimit(map, key, limit, windowMs)) return false;
  recordWindowHit(map, key, windowMs);
  return true;
}

function refreshDailyBudget() {
  const today = new Date().toISOString().slice(0, 10);
  if (dailyState.day !== today) {
    dailyState = { day: today, count: 0, spendWei: 0n };
  }
}

function getClientIp(req) {
  const remote = req.socket?.remoteAddress || 'unknown';
  const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (TRUST_CF_PROXY && isLoopback && typeof req.headers['cf-connecting-ip'] === 'string') {
    return req.headers['cf-connecting-ip'].trim() || remote;
  }
  return remote;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Payload too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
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

  // Cold-key maintenance does not generate fees; require explicit opt-in or direct wallet broadcast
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

function enqueueSend(fn) {
  const next = sendChain.then(fn, fn);
  sendChain = next.catch(() => {});
  return next;
}

const server = http.createServer(async (req, res) => {
  try {
    let url;
    try {
      // Fixed base prevents Host header injection and malformed-URL crashes
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      return sendJson(res, 400, { error: 'Malformed request URL' });
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
      const code = await publicClient.getCode({ address: ASHLATCH_ADDRESS }).catch(() => '0x');
      const relayerBalance = relayerAccount
        ? (await publicClient.getBalance({ address: relayerAccount.address }).catch(() => 0n)).toString()
        : '0';
      return sendJson(res, 200, {
        ok: true,
        chainId: 196,
        contract: ASHLATCH_ADDRESS,
        contractDeployed: Boolean(code && code !== '0x'),
        relayerReady: Boolean(walletClient),
        relayerAddress: relayerAccount?.address || null,
        relayerBalanceWei: relayerBalance,
        relayPolicy: ALLOW_COLD_RELAY ? 'all-actions-rate-limited' : 'fee-bearing-harvest-only',
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/relay') {
      const ip = getClientIp(req);
      if (!checkWindowLimit(ipHits, ip, 10, 10 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'IP rate limit exceeded. Try again shortly.' });
      }
      if (!walletClient || !relayerAccount) {
        return sendJson(res, 503, { error: 'Relayer wallet not configured on this instance.' });
      }

      let tokenIdStr = null;
      let acquiredFlight = false;
      try {
        const raw = await readBody(req);
        const body = JSON.parse(raw);
        const encoded = encodeAction(body);
        tokenIdStr = encoded.tokenIdStr;

        // Read-only quota check pre-auth so unauthenticated junk cannot grief a victim's tokenId quota
        if (isWindowOverLimit(tokenHits, tokenIdStr, 4, 60 * 60 * 1000)) {
          return sendJson(res, 429, { error: 'Per-position relay quota exceeded (4/hour). Submit directly via wallet.' });
        }

        if (inFlightTokens.has(tokenIdStr)) {
          return sendJson(res, 409, { error: 'A relay for this tokenId is already in flight.' });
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

          // Dry-run simulate first (serialized per relayer queue to eliminate concurrent replay races)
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
          recordWindowHit(tokenHits, tokenIdStr, 60 * 60 * 1000);

          const gas = await publicClient.estimateGas({
            account: relayerAccount.address,
            to: ASHLATCH_ADDRESS,
            data: encoded.data,
          });
          if (gas > MAX_RELAY_GAS) {
            throw Object.assign(new Error(`Estimated gas ${gas.toString()} exceeds safety ceiling.`), { httpStatus: 400 });
          }

          const estCostWei = ((gas * 120n) / 100n) * gasPrice;
          if (dailyState.spendWei + estCostWei > MAX_DAILY_SPEND_WEI) {
            throw Object.assign(new Error('Daily sponsored gas budget reached. Submit directly via wallet.'), { httpStatus: 429 });
          }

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

        return sendJson(res, 200, result);
      } catch (err) {
        const status = Number(err?.httpStatus) || 400;
        return sendJson(res, status, { error: err?.shortMessage || err?.message || 'Relay failed' });
      } finally {
        if (acquiredFlight && tokenIdStr !== null) inFlightTokens.delete(tokenIdStr);
      }
    }

    // Static SPA serving from web/dist
    if (req.method === 'GET' || req.method === 'HEAD') {
      const safePath = path.normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(DIST_DIR, safePath);
      if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'content-type': MIME[ext] || 'application/octet-stream',
          'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
        });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(filePath).pipe(res);
      }
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal server error' });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Ashlatch server + relayer listening on http://127.0.0.1:${PORT} (relayer=${relayerAccount?.address || 'disabled'})`);
});
