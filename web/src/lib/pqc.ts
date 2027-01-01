// Browser-safe wrapper around official vendored okx/xlayer-sdk (xlayer-pqc)
import * as mldsa from 'xlayer-pqc/ml-dsa';
import * as slhdsa from 'xlayer-pqc/slh-dsa';
import { keccak256, type Hex } from 'viem';

export interface AshlatchKeyBundle {
  version: 'ashlatch-keys-v1';
  createdAt: string;
  slhDsa: {
    algorithm: 'SLH-DSA-SHA2-128s';
    seedHex: Hex;
    publicKeyHex: Hex; // 32 bytes (bytes32)
  };
  mlDsa: {
    algorithm: 'ML-DSA-65';
    seedHex: Hex;
    publicKeyHex: Hex; // 1952 bytes
    publicKeyHash: Hex; // keccak256(publicKey)
  };
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) throw new Error('Invalid hex length');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): Hex {
  let out = '0x';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out as Hex;
}

export function randomBytes(len: number): Uint8Array {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return arr;
}

export function generateKeyBundle(): AshlatchKeyBundle {
  const slhSeed = randomBytes(48);
  const mlSeed = randomBytes(32);

  const slh = slhdsa.keygenFromSeed(slhSeed);
  const ml = mldsa.keygenFromSeed(mlSeed);
  const mlPkHex = bytesToHex(ml.publicKey);

  return {
    version: 'ashlatch-keys-v1',
    createdAt: new Date().toISOString(),
    slhDsa: {
      algorithm: 'SLH-DSA-SHA2-128s',
      seedHex: bytesToHex(slhSeed),
      publicKeyHex: bytesToHex(slh.publicKey),
    },
    mlDsa: {
      algorithm: 'ML-DSA-65',
      seedHex: bytesToHex(mlSeed),
      publicKeyHex: mlPkHex,
      publicKeyHash: keccak256(mlPkHex),
    },
  };
}

export function generateFreshMlDsaKey(): AshlatchKeyBundle['mlDsa'] {
  const mlSeed = randomBytes(32);
  const ml = mldsa.keygenFromSeed(mlSeed);
  const mlPkHex = bytesToHex(ml.publicKey);
  return {
    algorithm: 'ML-DSA-65',
    seedHex: bytesToHex(mlSeed),
    publicKeyHex: mlPkHex,
    publicKeyHash: keccak256(mlPkHex),
  };
}

export function signSlhDsaDigest(slhSeedHex: Hex, digestHex: Hex): Hex {
  const seed = hexToBytes(slhSeedHex);
  const digest = hexToBytes(digestHex);
  const { secretKey } = slhdsa.keygenFromSeed(seed);
  const sig = slhdsa.signDeterministic(secretKey, digest);
  return bytesToHex(sig);
}

export function signMlDsaDigest(mlSeedHex: Hex, digestHex: Hex): Hex {
  const seed = hexToBytes(mlSeedHex);
  const digest = hexToBytes(digestHex);
  const { secretKey } = mldsa.keygenFromSeed(seed);
  const sig = mldsa.signDeterministic(secretKey, digest);
  return bytesToHex(sig);
}

export interface LivePrecompileProbe {
  blockNumber: number;
  mlDsa: {
    valid: boolean;
    tamperedRejected: boolean;
    calldataBytes: number;
    gasEstimate: number;
    elapsedMs: number;
    pubKeyPrefix: string;
  };
  slhDsa: {
    valid: boolean;
    tamperedRejected: boolean;
    calldataBytes: number;
    gasEstimate: number;
    elapsedMs: number;
    pubKeyHex: string;
  };
}

async function rpcCall(rpcUrl: string, method: string, params: unknown[]) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || 'RPC error');
  return json.result;
}

export async function runLivePrecompileProbe(rpcUrl: string): Promise<LivePrecompileProbe> {
  const blockHex = (await rpcCall(rpcUrl, 'eth_blockNumber', [])) as string;
  const blockNumber = parseInt(blockHex, 16);

  const challenge = keccak256(bytesToHex(randomBytes(32)));
  const digestBytes = hexToBytes(challenge);

  // 1. ML-DSA-65 live browser sign + X Layer mainnet precompile verify
  const tMl0 = performance.now();
  const ml = mldsa.keygenFromSeed(randomBytes(32));
  const mlSig = mldsa.signDeterministic(ml.secretKey, digestBytes);
  const mlInput = mldsa.encodeVerifyInput(ml.publicKey, mlSig, digestBytes);
  const mlBad = new Uint8Array(mlInput);
  mlBad[mlBad.length - 1] ^= 0x01;

  const [mlRes, mlBadRes, mlGasHex] = await Promise.all([
    rpcCall(rpcUrl, 'eth_call', [{ to: mldsa.ML_DSA_PRECOMPILE_ADDRESS_HEX, data: bytesToHex(mlInput) }, 'latest']),
    rpcCall(rpcUrl, 'eth_call', [{ to: mldsa.ML_DSA_PRECOMPILE_ADDRESS_HEX, data: bytesToHex(mlBad) }, 'latest']),
    rpcCall(rpcUrl, 'eth_estimateGas', [{ to: mldsa.ML_DSA_PRECOMPILE_ADDRESS_HEX, data: bytesToHex(mlInput) }]),
  ]);
  const mlMs = Math.round(performance.now() - tMl0);

  // 2. SLH-DSA-SHA2-128s live browser sign + X Layer mainnet precompile verify
  const tSlh0 = performance.now();
  const slh = slhdsa.keygenFromSeed(randomBytes(48));
  const slhSig = slhdsa.signDeterministic(slh.secretKey, digestBytes);
  const slhInput = slhdsa.encodeVerifyInput(slh.publicKey, digestBytes, slhSig);
  const slhBad = new Uint8Array(slhInput);
  slhBad[slhBad.length - 1] ^= 0x01;

  const [slhRes, slhBadRes, slhGasHex] = await Promise.all([
    rpcCall(rpcUrl, 'eth_call', [{ to: slhdsa.SLH_DSA_PRECOMPILE_ADDRESS_HEX, data: bytesToHex(slhInput) }, 'latest']),
    rpcCall(rpcUrl, 'eth_call', [{ to: slhdsa.SLH_DSA_PRECOMPILE_ADDRESS_HEX, data: bytesToHex(slhBad) }, 'latest']),
    rpcCall(rpcUrl, 'eth_estimateGas', [{ to: slhdsa.SLH_DSA_PRECOMPILE_ADDRESS_HEX, data: bytesToHex(slhInput) }]),
  ]);
  const slhMs = Math.round(performance.now() - tSlh0);

  return {
    blockNumber,
    mlDsa: {
      valid: mldsa.decodeOutput(mlRes as string),
      tamperedRejected: !mldsa.decodeOutput(mlBadRes as string),
      calldataBytes: mlInput.length,
      gasEstimate: parseInt(mlGasHex as string, 16),
      elapsedMs: mlMs,
      pubKeyPrefix: `${bytesToHex(ml.publicKey).slice(0, 14)}…`,
    },
    slhDsa: {
      valid: slhdsa.decodeOutput(slhRes as string),
      tamperedRejected: !slhdsa.decodeOutput(slhBadRes as string),
      calldataBytes: slhInput.length,
      gasEstimate: parseInt(slhGasHex as string, 16),
      elapsedMs: slhMs,
      pubKeyHex: bytesToHex(slh.publicKey),
    },
  };
}
