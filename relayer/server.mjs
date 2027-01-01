import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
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
const RELAYER_PK = process.env.BURNER_PRIVATE_KEY || process.env.RELAYER_PRIVATE_KEY || '';
const MAX_RELAY_GAS = BigInt(process.env.MAX_RELAY_GAS || '1200000');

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

// Simple in-memory IP rate limiter: max 20 relays / 10 min per IP
const ipHits = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const list = (ipHits.get(ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= 20) return false;
  list.push(now);
  ipHits.set(ip, list);
  return true;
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
  if (action === 'harvest') {
    if (!isAddress(body.recipient) || !isHex(body.mlDsaPk) || !isHex(body.mlDsaSig)) {
      throw new Error('Invalid harvest arguments');
    }
    return encodeFunctionData({
      abi: ASHLATCH_RELAY_ABI,
      functionName: 'harvest',
      args: [
        BigInt(body.tokenId),
        body.recipient,
        BigInt(body.amount0Max),
        BigInt(body.amount1Max),
        BigInt(body.deadline),
        body.mlDsaPk,
        body.mlDsaSig,
      ],
    });
  }
  if (action === 'rotateHarvestKey') {
    if (!isHex(body.newMlDsaPkHash) || !isHex(body.slhSig)) throw new Error('Invalid rotate arguments');
    return encodeFunctionData({
      abi: ASHLATCH_RELAY_ABI,
      functionName: 'rotateHarvestKey',
      args: [BigInt(body.tokenId), body.newMlDsaPkHash, BigInt(body.deadline), body.slhSig],
    });
  }
  if (action === 'extendLock') {
    if (!isHex(body.slhSig)) throw new Error('Invalid extend arguments');
    return encodeFunctionData({
      abi: ASHLATCH_RELAY_ABI,
      functionName: 'extendLock',
      args: [BigInt(body.tokenId), BigInt(body.newUnlockTime), BigInt(body.deadline), body.slhSig],
    });
  }
  if (action === 'burnForever') {
    if (!isHex(body.slhSig)) throw new Error('Invalid burnForever arguments');
    return encodeFunctionData({
      abi: ASHLATCH_RELAY_ABI,
      functionName: 'burnForever',
      args: [BigInt(body.tokenId), BigInt(body.deadline), body.slhSig],
    });
  }
  if (action === 'withdraw') {
    if (!isAddress(body.recipient) || !isHex(body.slhSig)) throw new Error('Invalid withdraw arguments');
    return encodeFunctionData({
      abi: ASHLATCH_RELAY_ABI,
      functionName: 'withdraw',
      args: [BigInt(body.tokenId), body.recipient, BigInt(body.deadline), body.slhSig],
    });
  }
  throw new Error(`Unsupported relay action: ${String(action)}`);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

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
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/relay') {
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').toString().split(',')[0].trim();
    if (!checkRateLimit(ip)) {
      return sendJson(res, 429, { error: 'Rate limit exceeded. Try again shortly.' });
    }
    if (!walletClient || !relayerAccount) {
      return sendJson(res, 503, { error: 'Relayer wallet not configured on this instance.' });
    }
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw);
      const data = encodeAction(body);

      // Dry-run simulate first so invalid PQ signatures never spend gas
      await publicClient.call({
        account: relayerAccount.address,
        to: ASHLATCH_ADDRESS,
        data,
      });

      const gas = await publicClient.estimateGas({
        account: relayerAccount.address,
        to: ASHLATCH_ADDRESS,
        data,
      });
      if (gas > MAX_RELAY_GAS) {
        return sendJson(res, 400, { error: `Estimated gas ${gas.toString()} exceeds safety ceiling.` });
      }

      const txHash = await walletClient.sendTransaction({
        to: ASHLATCH_ADDRESS,
        data,
        gas: (gas * 120n) / 100n,
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      return sendJson(res, 200, {
        txHash,
        status: receipt.status,
        gasUsed: receipt.gasUsed.toString(),
        explorerUrl: `https://www.okx.com/web3/explorer/xlayer/tx/${txHash}`,
      });
    } catch (err) {
      return sendJson(res, 400, { error: err?.shortMessage || err?.message || 'Relay failed' });
    }
  }

  // Static SPA serving from web/dist
  if (req.method === 'GET' || req.method === 'HEAD') {
    const safePath = path.normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(DIST_DIR, safePath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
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
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Ashlatch server + relayer listening on http://127.0.0.1:${PORT} (relayer=${relayerAccount?.address || 'disabled'})`);
});
