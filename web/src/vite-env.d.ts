/// <reference types="vite/client" />

declare module 'xlayer-pqc/ml-dsa' {
  export const ML_DSA_PRECOMPILE_ADDRESS_HEX: string;
  export function keygenFromSeed(seed: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array };
  export function signDeterministic(secretKey: Uint8Array, msg: Uint8Array): Uint8Array;
  export function encodeVerifyInput(pk: Uint8Array, sig: Uint8Array, msg: Uint8Array): Uint8Array;
  export function decodeOutput(hex: string): boolean;
  export function toHex(bytes: Uint8Array): string;
}

declare module 'xlayer-pqc/slh-dsa' {
  export const SLH_DSA_PRECOMPILE_ADDRESS_HEX: string;
  export function keygenFromSeed(seed: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array };
  export function signDeterministic(secretKey: Uint8Array, msg: Uint8Array): Uint8Array;
  export function encodeVerifyInput(pk: Uint8Array, msg: Uint8Array, sig: Uint8Array): Uint8Array;
  export function decodeOutput(hex: string): boolean;
  export function toHex(bytes: Uint8Array): string;
}
