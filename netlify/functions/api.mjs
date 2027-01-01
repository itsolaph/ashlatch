import {
  createPublicClient,
  createWalletClient,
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

export default async (req) => {
  const url = new URL(req.url);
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
    });
  }

  if (req.method === 'POST' && cleanPath === '/relay') {
    if (!relayerAccount) {
      return jsonRes({ error: 'Relayer not configured' }, 503);
    }
    try {
      const body = await req.json();
      const data = encodeAction(body);

      // Dry-run eth_call simulation first so invalid PQ signatures never spend gas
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
        return jsonRes({ error: `Estimated gas ${gas.toString()} exceeds limit.` }, 400);
      }

      const walletClient = createWalletClient({ account: relayerAccount, chain: xlayer, transport: http(RPC_URL) });
      const nonce = await publicClient.getTransactionCount({ address: relayerAccount.address, blockTag: 'pending' });
      const txHash = await walletClient.sendTransaction({
        to: ASHLATCH_ADDRESS,
        data,
        nonce,
        gas: (gas * 120n) / 100n,
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      return jsonRes({
        txHash,
        status: receipt.status,
        gasUsed: receipt.gasUsed.toString(),
        explorerUrl: `https://www.okx.com/web3/explorer/xlayer/tx/${txHash}`,
      });
    } catch (err) {
      return jsonRes({ error: err?.shortMessage || err?.message || 'Relay failed' }, 400);
    }
  }

  return jsonRes({ error: 'Not found' }, 404);
};

export const config = {
  path: ['/api/*'],
};
