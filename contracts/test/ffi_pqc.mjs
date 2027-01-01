#!/usr/bin/env node
// FFI helper for Foundry tests: wraps official vendored okx/xlayer-sdk (xlayer-pqc)
import * as mldsa from '../../packages/xlayer-pqc/ml-dsa/index.js';
import * as slhdsa from '../../packages/xlayer-pqc/slh-dsa/index.js';

const [cmd, ...args] = process.argv.slice(2);

function hexToBytes(h) {
  const s = h.startsWith('0x') ? h.slice(2) : h;
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

if (cmd === 'slh-keygen') {
  const seed = hexToBytes(args[0]); // 48 bytes
  const { publicKey } = slhdsa.keygenFromSeed(seed);
  process.stdout.write(slhdsa.toHex(publicKey));
} else if (cmd === 'slh-sign') {
  const seed = hexToBytes(args[0]); // 48 bytes
  const msg = hexToBytes(args[1]); // 32 bytes
  const { secretKey } = slhdsa.keygenFromSeed(seed);
  const sig = slhdsa.signDeterministic(secretKey, msg);
  process.stdout.write(slhdsa.toHex(sig));
} else if (cmd === 'slh-verify') {
  const input = hexToBytes(args[0]); // 7920 bytes
  const ok = slhdsa.verifyInput(input);
  process.stdout.write(ok ? '0x0000000000000000000000000000000000000000000000000000000000000001' : '0x0000000000000000000000000000000000000000000000000000000000000000');
} else if (cmd === 'ml-keygen') {
  const seed = hexToBytes(args[0]); // 32 bytes
  const { publicKey } = mldsa.keygenFromSeed(seed);
  process.stdout.write(mldsa.toHex(publicKey));
} else if (cmd === 'ml-sign') {
  const seed = hexToBytes(args[0]); // 32 bytes
  const msg = hexToBytes(args[1]);
  const { secretKey } = mldsa.keygenFromSeed(seed);
  const sig = mldsa.signDeterministic(secretKey, msg);
  process.stdout.write(mldsa.toHex(sig));
} else if (cmd === 'ml-verify') {
  const input = hexToBytes(args[0]);
  const ok = mldsa.verifyInput(input);
  process.stdout.write(ok ? '0x0000000000000000000000000000000000000000000000000000000000000001' : '0x0000000000000000000000000000000000000000000000000000000000000000');
} else {
  console.error('unknown cmd:', cmd);
  process.exit(1);
}
