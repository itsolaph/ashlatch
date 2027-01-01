# Ashlatch

Immutable dual-post-quantum Uniswap V3 LP Burn-and-Earn and Term-Latch protocol on **X Layer Mainnet (Chain ID 196)**.

Burn your Uniswap V3 liquidity position permanently (or set a Term-Latch) under a 32-byte **SLH-DSA-SHA2-128s (FIPS 205)** cold root key, and collect trading fees gaslessly to any fresh wallet using **ML-DSA-65 (FIPS 204)** — with zero `ecrecover`, zero proxy, and zero admin keys.

## Why Ashlatch Exists

- **LP burns to `0xdead` throw away creator fee revenue forever.** Teams and token deployers sacrifice ongoing Uniswap V3 trading fees just to prove principal cannot be withdrawn.
- **Classical ECDSA LP lockers break under post-quantum key retirement.** Token deployers expose their ECDSA public key on day one. On X Layer, once an account activates `EoaPolicy.disableEoaSign()`, classical ECDSA signing and `ecrecover` are blocked for that address — stranding ECDSA-bound positions and long-lived fee rights.
- **Ashlatch separates principal permanence from fee collection using both native X Layer precompiles:**
  - **SLH-DSA-SHA2-128s (`0x786C617965720000000000000000000000000101`):** 32-byte stateless hash-based cold root (1 EVM storage slot, zero lattice assumptions). Verified inside `lock()` via proof-of-possession (stamping the lock transaction itself with X Layer Explorer's Post-Quantum badge) and exclusively authorized to `rotateHarvestKey()`, `extendLock()`, `burnForever()`, or `withdraw()` expired Term-Latch positions.
  - **ML-DSA-65 (`0x786C617965720000000000000000000000000100`):** Lattice-based hot harvest key authorizing permissionlessly relayable `harvest()` calls to any fresh destination wallet.
  - **Native `PQSBT` + `EoaPolicy` Fee Tier:** Free to lock, 0% on principal. Protocol cut on harvested LP fees is **5.00% standard** or **2.50% for creators verified via `PQSBT.balanceOf() > 0` or `EoaPolicy.isEoaSignDisabled()`**. Protocol fees accrue via pull-pattern and are sweepable only by an immutable `treasurySlhPk`.

## Architecture

```text
Ashlatch/
├── contracts/          # Immutable Ashlatch.sol (Solidity 0.8.28), Foundry tests (FFI FIPS 204/205 + fuzz), Deploy.s.sol
├── packages/xlayer-pqc # Vendored official okx/xlayer-sdk pqc/js (ML-DSA-65 & SLH-DSA-SHA2-128s)
├── web/                # Vite + React + TypeScript frontend (browser PQ keygen/signing + live chain 196 verifier)
├── relayer/            # Thin simulation-first gasless relayer + static SPA server
└── scripts/            # Live X Layer mainnet precompile verification script
```

## X Layer Mainnet (Chain ID 196) Addresses

| Contract | Address | Role |
| --- | --- | --- |
| **Ashlatch** | `0x63A8DC78D2cF4b1740C8718D79773F37139CB45C` | Immutable LP Burn & Term-Latch core |
| **ML-DSA-65 Precompile** | `0x786C617965720000000000000000000000000100` | FIPS 204 verifier (`pk \|\| sig \|\| msg`) |
| **SLH-DSA-128s Precompile** | `0x786C617965720000000000000000000000000101` | FIPS 205 verifier (`pk \|\| msg \|\| sig`) |
| **Uniswap V3 PositionManager** | `0x315e413A11AB0df498eF83873012430ca36638Ae` | Uniswap V3 LP NFTs |
| **X Layer EoaPolicy** | `0x97cfA1F04861fEC1d3093Caae908261Fbe4e61Ae` | ECDSA disable policy & 2.5% creator tier |
| **X Layer PQSBT** | `0xb6cFCEf7BFA347e9976d2a22Eec6b8E48002Db04` | Post-Quantum SBT & 2.5% creator tier |

## Security Properties

1. **Immutable & zero-admin:** No proxy, no owner, no pause switch, no fee changes.
2. **Zero `ecrecover`:** Verified empty grep on compiled Solidity 0.8.28 Yul IR (`forge inspect Ashlatch irOptimized`).
3. **Proof-of-possession on `lock()`:** Proves cold SLH-DSA key validity before custody transfers, bound to `msg.sender`, `block.chainid`, `address(this)`, `tokenId`, `nonce`, and `deadline`.
4. **Defensive ERC-20 handling:** Balance-delta accounting handles fee-on-transfer and void-return tokens; independent `amount0Max` / `amount1Max` bounds prevent a paused token from blocking harvests of the paired asset; pull-based `protocolFees` prevents treasury DoS.
5. **Non-resetting nonces:** Monotonic per-`tokenId` nonces persist across Term-Latch withdrawals and re-locks.

## Local Verification & Build

```bash
# 1. Install vendored xlayer-pqc dependencies
cd packages/xlayer-pqc && npm install

# 2. Run Foundry unit, fuzz (256 runs), and real NIST FIPS 204/205 FFI tests
cd ../../contracts && forge test -vv

# 3. Verify real signatures directly against live X Layer Mainnet precompiles
cd .. && node scripts/live-precompile-verify.mjs

# 4. Build web frontend
cd web && npm install && npm run build

# 5. Start local web + gasless relayer server
cd ../relayer && npm install && PORT=8787 node server.mjs
```

## Third-Party Attributions

- **OKX X Layer SDK (`okx/xlayer-sdk`)** — `packages/xlayer-pqc` vendored from `okx/xlayer-sdk/pqc/js` (MIT / Apache-2.0).
- **`@noble/post-quantum` & `@noble/hashes`** — pure-JS audited NIST FIPS 204 / FIPS 205 primitives by Paul Miller (MIT).
- **Uniswap V3 Periphery Interfaces** — `INonfungiblePositionManager` integration (GPL-2.0-or-later interface definitions).
- **Self-hosted Fonts** — Manrope, Geist, and Geist Mono via `@fontsource` (OFL-1.1).

## License

MIT — see [LICENSE](./LICENSE).
