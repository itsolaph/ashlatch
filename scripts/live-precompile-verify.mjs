#!/usr/bin/env node
// Live X Layer Mainnet (chain ID 196) end-to-end precompile verification test
// Proves official vendored xlayer-pqc ML-DSA-65 & SLH-DSA-SHA2-128s signatures
// return 0x...01 (valid) and 0x...00 (tampered) on live https://rpc.xlayer.tech
import { createHash } from 'node:crypto';
import * as mldsa from '../packages/xlayer-pqc/ml-dsa/index.js';
import * as slhdsa from '../packages/xlayer-pqc/slh-dsa/index.js';

const RPC = process.env.XLAYER_RPC || 'https://rpc.xlayer.tech';

async function rpc(method, params = []) {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'ashlatch-verify/1.0' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(`RPC error: ${JSON.stringify(j.error)}`);
  return j.result;
}

const chainId = parseInt(await rpc('eth_chainId'), 16);
const blockNum = parseInt(await rpc('eth_blockNumber'), 16);
console.log(`Connected to X Layer RPC: chainId=${chainId} block=${blockNum}`);
if (chainId !== 196) throw new Error(`Expected chain 196, got ${chainId}`);

// 1. Live ML-DSA-65 test (precompile 0x786c...0100)
const mlSeed = new Uint8Array(32).fill(0x42);
const ml = mldsa.keygenFromSeed(mlSeed);
const digest = new Uint8Array(createHash('sha256').update('ashlatch-v1-mainnet-verify').digest());
const mlSig = mldsa.signDeterministic(ml.secretKey, digest);
const mlCalldata = mldsa.encodeVerifyInput(ml.publicKey, mlSig, digest);
const mlRes = await rpc('eth_call', [{ to: mldsa.ML_DSA_PRECOMPILE_ADDRESS_HEX, data: mldsa.toHex(mlCalldata) }, 'latest']);
const mlGas = parseInt(await rpc('eth_estimateGas', [{ to: mldsa.ML_DSA_PRECOMPILE_ADDRESS_HEX, data: mldsa.toHex(mlCalldata) }]), 16);
if (!mldsa.decodeOutput(mlRes)) throw new Error('ML-DSA valid sig rejected on mainnet!');

const badMl = new Uint8Array(mlCalldata);
badMl[badMl.length - 1] ^= 0x01;
const badMlRes = await rpc('eth_call', [{ to: mldsa.ML_DSA_PRECOMPILE_ADDRESS_HEX, data: mldsa.toHex(badMl) }, 'latest']);
if (mldsa.decodeOutput(badMlRes)) throw new Error('ML-DSA tampered sig accepted on mainnet!');
console.log(`ML-DSA-65 live mainnet precompile PASS (valid=1, tampered=0, estGas=${mlGas}, calldata=${mlCalldata.length}B)`);

// 2. Live SLH-DSA-SHA2-128s test (precompile 0x786c...0101)
const slhSeed = new Uint8Array(48).fill(0x77);
const slh = slhdsa.keygenFromSeed(slhSeed);
const slhSig = slhdsa.signDeterministic(slh.secretKey, digest);
const slhCalldata = slhdsa.encodeVerifyInput(slh.publicKey, digest, slhSig);
const slhRes = await rpc('eth_call', [{ to: slhdsa.SLH_DSA_PRECOMPILE_ADDRESS_HEX, data: slhdsa.toHex(slhCalldata) }, 'latest']);
const slhGas = parseInt(await rpc('eth_estimateGas', [{ to: slhdsa.SLH_DSA_PRECOMPILE_ADDRESS_HEX, data: slhdsa.toHex(slhCalldata) }]), 16);
if (!slhdsa.decodeOutput(slhRes)) throw new Error('SLH-DSA valid sig rejected on mainnet!');

const badSlh = new Uint8Array(slhCalldata);
badSlh[badSlh.length - 1] ^= 0x01;
const badSlhRes = await rpc('eth_call', [{ to: slhdsa.SLH_DSA_PRECOMPILE_ADDRESS_HEX, data: slhdsa.toHex(badSlh) }, 'latest']);
if (slhdsa.decodeOutput(badSlhRes)) throw new Error('SLH-DSA tampered sig accepted on mainnet!');
console.log(`SLH-DSA-SHA2-128s live mainnet precompile PASS (valid=1, tampered=0, estGas=${slhGas}, calldata=${slhCalldata.length}B)`);
