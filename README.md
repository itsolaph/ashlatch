# Ashlatch

Immutable dual-post-quantum Uniswap V3 LP Burn-and-Earn and Term-Latch protocol live on **X Layer Mainnet (Chain ID 196)**.

Burn your Uniswap V3 liquidity position permanently (or set a Term-Latch) under a 32-byte **SLH-DSA-SHA2-128s (FIPS 205)** cold root key, and collect trading fees gaslessly to any fresh wallet using **ML-DSA-65 (FIPS 204)** — with zero `ecrecover`, zero proxy, and zero admin keys.

## Live X Layer Mainnet Deployment & Verified Proofs (Chain ID 196)

- **Ashlatch Contract:** [`0x63A8DC78D2cF4b1740C8718D79773F37139CB45C`](https://www.okx.com/web3/explorer/xlayer/address/0x63A8DC78D2cF4b1740C8718D79773F37139CB45C)
- **Source Verification (Sourcify `exact_match`):** [repo.sourcify.dev/196/0x63A8DC78D2cF4b1740C8718D79773F37139CB45C](https://repo.sourcify.dev/196/0x63A8DC78D2cF4b1740C8718D79773F37139CB45C)
- **Active Live Uniswap V3 LP Positions (`USDG / WOKB · 0.05%`):**
  - **`#104928`** — Permanent PQ Burn & Earn (`unlockTime = 0`), harvested live via ML-DSA-65 (direct + gasless `/api/relay`)
  - **`#104929`** — 365-day PQ Term-Latch (exercised key rotation, expiry withdrawal, and monotonic-nonce re-lock live on mainnet)

| Step | Precompile / Role | Gas Used | X Layer Mainnet Transaction |
| --- | --- | ---: | --- |
| Deploy `Ashlatch` | Immutable Solidity 0.8.28 | 2,275,644 | [`0x8062cf1c…11fd061`](https://www.okx.com/web3/explorer/xlayer/tx/0x8062cf1ca80fa9836ff4e6d24c36c50110b20ba6abe88d22b81ac473b11fd061) |
| Lock `#104928` (Permanent Burn) | SLH-DSA-128s PoP (`0x…0101`) | 524,213 | [`0x20b19acb…0c85b5d`](https://www.okx.com/web3/explorer/xlayer/tx/0x20b19acb431175c0b5f26b3d5405a8d5ccae3892da7a40bbc31c57d6f0c85b5d) |
| Harvest `#104928` (Direct ML-DSA) | ML-DSA-65 (`0x…0100`) | 405,923 | [`0x754b183e…c7f331`](https://www.okx.com/web3/explorer/xlayer/tx/0x754b183e75dc720f9a148fe48b4a66a08cc52039a6291fbd770c046124c7f331) |
| Harvest `#104928` via `POST /api/relay` | ML-DSA-65 Gasless Relayer | 353,324 | [`0x5fb92066…1750e766`](https://www.okx.com/web3/explorer/xlayer/tx/0x5fb920665bc55940ff1a4525dd6ea4498091729f55c525da253639a51750e766) |
| Sweep Protocol Fees | SLH-DSA-128s Treasury Root | 337,760 | [`0x5643177b…3060057`](https://www.okx.com/web3/explorer/xlayer/tx/0x5643177b16b65e5410e2a985bc37171e9c3b4f4d4a145123d1f5db5053060057) |
| Lock `#104929` (Term-Latch) | SLH-DSA-128s PoP (`0x…0101`) | 475,570 | [`0x9efafd0e…fdc46122`](https://www.okx.com/web3/explorer/xlayer/tx/0x9efafd0e810008f894561165f7536c6cb89f059fac1520eab8b43569fdc46122) |
| Rotate Harvest Key (`#104929`) | SLH-DSA-128s (`0x…0101`) | 337,370 | [`0x7a959910…e77ba95`](https://www.okx.com/web3/explorer/xlayer/tx/0x7a9599105a3111cebc12c330325771e72ebd5f71c99b7b6c9df76ea40e77ba95) |
| Withdraw Expired (`#104929`) | SLH-DSA-128s (`0x…0101`) | 337,280 | [`0x32818706…17a78add`](https://www.okx.com/web3/explorer/xlayer/tx/0x3281870679361ac860cf9cf71ed49a00bd013cc73abcc261ca65466317a78add) |
| Re-Lock `#104929` (365d, Nonce 3) | SLH-DSA-128s (`0x…0101`) | 458,434 | [`0x0fb46751…bef6d57a`](https://www.okx.com/web3/explorer/xlayer/tx/0x0fb46751a8a421ed4aad26fe620bb0e8f80b112880e59901e7442db1bef6d57a) |

## Why Ashlatch Exists

- **LP burns to `0xdead` throw away creator fee revenue forever.** Token teams sacrifice ongoing Uniswap V3 trading fees just to prove LP principal cannot be pulled.
- **Classical ECDSA LP lockers break under post-quantum key retirement.** Token deployers expose their ECDSA public key on day one. On X Layer, once an account activates `EoaPolicy.disableEoaSign()`, classical ECDSA signing and `ecrecover` are blocked for that address — stranding ECDSA-bound positions and long-lived fee rights.
- **Ashlatch decouples principal permanence from fee collection using both native X Layer precompiles:**
  - **SLH-DSA-SHA2-128s (`0x786C617965720000000000000000000000000101`):** 32-byte stateless hash-based cold root (1 EVM storage slot, zero lattice assumptions). Verified inside `lock()` via proof-of-possession (stamping the lock tx itself with X Layer Explorer's Post-Quantum badge) and exclusively authorized to `rotateHarvestKey()`, `extendLock()`, `burnForever()`, or `withdraw()` expired Term-Latch positions.
  - **ML-DSA-65 (`0x786C617965720000000000000000000000000100`):** Lattice-based hot harvest key authorizing permissionlessly relayable `harvest()` calls to any fresh destination wallet.
  - **Native `PQSBT` + `EoaPolicy` Fee Tier:** Free to lock, 0% on principal. Protocol cut on harvested LP fees is **5.00% standard** or **2.50% for creators verified via `PQSBT.balanceOf() > 0` or `EoaPolicy.isEoaSignDisabled()`**. Protocol fees accrue via pull-pattern and are sweepable only by an immutable `treasurySlhPk`.

## Architecture

```text
ashlatch/
├── contracts/          # Immutable Ashlatch.sol (Solidity 0.8.28), Foundry tests (FFI FIPS 204/205 + fuzz), Deploy.s.sol
├── deployments/        # Verified X Layer mainnet proof ledger (mainnet-proof.json)
├── packages/xlayer-pqc # Vendored official okx/xlayer-sdk pqc/js (ML-DSA-65 & SLH-DSA-SHA2-128s)
├── web/                # Vite + React + TypeScript frontend (browser PQ keygen/signing + live chain 196 verifier)
├── relayer/            # Thin simulation-first gasless relayer + static SPA server
├── netlify/            # Serverless /api/relay & /api/health adapter
└── scripts/            # Live X Layer mainnet precompile verification & lifecycle scripts
```

## X Layer Mainnet (Chain ID 196) Ecosystem Contracts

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
6. **Hardened gasless relayer:** Sponsored `/api/relay` subsidizes only fee-bearing `harvest()` transactions above the minimum payout threshold (`MIN_HARVEST_PAYOUT_RAW`, default `1000` raw units, blocking 1-wei dust relays). On the standalone single-process Node server (`relayer/server.mjs`), requests are serialized with per-`tokenId` in-flight deduplication, post-simulation per-position quotas, and daily gas caps. On stateless serverless deployments (`netlify/functions/api.mjs`), sponsored relaying fails closed to allowlisted `tokenId`s (`RELAY_ALLOWLIST_TOKEN_IDS`, defaulting to the live demo positions `104928,104929`). Cold-key maintenance (`rotateHarvestKey`, `extendLock`, `burnForever`, `withdraw`) defaults to direct wallet broadcast and remains 100% permissionless.

## Known V1 Limitations & Threat Model

- **Shared per-`tokenId` nonce between hot `harvest()` and cold `rotateHarvestKey()` (`Ashlatch.sol`):** Because both `harvest()` and `rotateHarvestKey()` increment the same `nonces[tokenId]`, a compromised ML-DSA hot key could repeatedly submit tiny `harvest(amount0Max=1)` transactions while uncollected fees remain owed, incrementing `nonces[tokenId]` and disrupting pending SLH-DSA rotation signatures until fees reach zero or a rotation lands between harvests. V2 will isolate `coldNonces[tokenId]` from `harvestNonces[tokenId]`.
- **Exact-amount `sweepProtocolFees()` digest:** Because the treasury SLH-DSA signature binds the exact accrued `protocolFees[token]` balance, a concurrent harvest in the same block causes the sweep to revert harmlessly (no funds at risk) until re-signed. V2 will bind a max/wildcard sweep amount.

## Reproducible Verification Steps

```bash
# 1. Install vendored xlayer-pqc dependencies
cd packages/xlayer-pqc && npm install

# 2. Run Foundry unit, fuzz (256 runs), and real NIST FIPS 204/205 FFI tests
cd ../../contracts && forge test -vv

# 3. Verify zero ecrecover instructions in compiled Yul IR
forge inspect Ashlatch irOptimized | grep -i ecrecover || echo "ZERO ECRECOVER"

# 4. Verify live X Layer Mainnet precompiles directly against https://rpc.xlayer.tech
cd .. && node scripts/live-precompile-verify.mjs

# 5. Read live active locked positions directly from mainnet
cast call 0x63A8DC78D2cF4b1740C8718D79773F37139CB45C "getActiveTokenIds(uint256,uint256)(uint256[],uint256)" 0 10 --rpc-url https://rpc.xlayer.tech

# 6. Build web frontend & run local server + gasless relayer
cd web && npm install && npm run build
cd ../relayer && npm install && PORT=8788 node server.mjs
```

## Credits & Third-Party Licenses

| Dependency / Source | Usage | License |
| --- | --- | --- |
| [okx/xlayer-sdk](https://github.com/okx/xlayer-sdk) (`pqc/js`) | Vendored ML-DSA-65 & SLH-DSA-SHA2-128s JS SDK | MIT / Apache-2.0 |
| [@noble/post-quantum](https://github.com/paulmillr/noble-post-quantum) & `@noble/hashes` | Pure-JS NIST FIPS 204 / FIPS 205 primitives | MIT |
| [Uniswap V3 Periphery](https://github.com/Uniswap/v3-periphery) | `INonfungiblePositionManager` & `SwapRouter02` interfaces | GPL-2.0-or-later |
| [viem](https://github.com/wevm/viem) | EVM RPC, ABI encoding, and wallet client | MIT |
| [Fontsource](https://fontsource.org/) (`Manrope`, `Geist`, `Geist Mono`) | Self-hosted typography | OFL-1.1 |

## License

MIT — see [LICENSE](./LICENSE).
