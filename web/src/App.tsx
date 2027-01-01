import { useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, ExternalLink, Shield, Wallet } from 'lucide-react';
import type { Address } from 'viem';
import { TopologyHero } from './components/TopologyHero';
import { ProtocolWalkthrough } from './components/ProtocolWalkthrough';
import { Workspace } from './components/Workspace';
import { ASHLATCH_ADDRESS, XLAYER_CONTRACTS, XLAYER_EXPLORER } from './lib/constants';
import { fetchNetworkTelemetry, shortHex, type NetworkTelemetry } from './lib/xlayer';

function AshlatchMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="6" fill="#0F1115" />
      <path
        d="M8 14.5V10.5C8 8.29086 9.79086 6.5 12 6.5C14.2091 6.5 16 8.29086 16 10.5V14.5"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <rect x="7" y="12.5" width="10" height="5.5" rx="1.8" fill="#2563EB" />
      <circle cx="12" cy="15.25" r="1.1" fill="#FFFFFF" />
    </svg>
  );
}

const INVARIANTS = [
  ['01', 'Zero proxy, zero owner, zero pause switch, zero fee mutation'],
  ['02', 'Zero ecrecover instructions in compiled Solidity 0.8.28 Yul IR'],
  ['03', 'Balance-delta accounting for fee-on-transfer and void-return ERC-20s'],
  ['04', 'Independent token0 / token1 harvest bounds prevent single-token DoS'],
  ['05', 'Monotonic per-tokenId nonces never reset across Term-Latch re-locks'],
] as const;

const MAINNET_PROOFS = [
  ['Deploy Ashlatch', '0x8062cf1ca80fa9836ff4e6d24c36c50110b20ba6abe88d22b81ac473b11fd061', 'Sourcify exact_match'],
  ['Lock #104928 (Permanent Burn)', '0x20b19acb431175c0b5f26b3d5405a8d5ccae3892da7a40bbc31c57d6f0c85b5d', 'SLH-DSA-128s PoP'],
  ['Harvest #104928 (Direct ML-DSA)', '0x754b183e75dc720f9a148fe48b4a66a08cc52039a6291fbd770c046124c7f331', 'ML-DSA-65'],
  ['Harvest #104928 (Gasless /api/relay)', '0x5fb920665bc55940ff1a4525dd6ea4498091729f55c525da253639a51750e766', 'ML-DSA-65 Relay'],
  ['Sweep Protocol Fee', '0x5643177b16b65e5410e2a985bc37171e9c3b4f4d4a145123d1f5db5053060057', 'SLH-DSA Treasury'],
  ['Lock #104929 (Term-Latch)', '0x9efafd0e810008f894561165f7536c6cb89f059fac1520eab8b43569fdc46122', 'SLH-DSA-128s PoP'],
  ['Rotate Harvest Key (#104929)', '0x7a9599105a3111cebc12c330325771e72ebd5f71c99b7b6c9df76ea40e77ba95', 'SLH-DSA-128s'],
  ['Withdraw Expired (#104929)', '0x3281870679361ac860cf9cf71ed49a00bd013cc73abcc261ca65466317a78add', 'SLH-DSA-128s'],
  ['Re-Lock 365d (Nonce 3)', '0x0fb46751a8a421ed4aad26fe620bb0e8f80b112880e59901e7442db1bef6d57a', 'SLH-DSA-128s'],
] as const;

export function App() {
  const [telemetry, setTelemetry] = useState<NetworkTelemetry | null>(null);
  const [account, setAccount] = useState<Address | null>(null);
  const [tab, setTab] = useState<'verify' | 'lock' | 'harvest'>('verify');
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  useEffect(() => {
    fetchNetworkTelemetry().then(setTelemetry).catch(() => {});
  }, []);

  async function handleConnectWallet(): Promise<Address | null> {
    const w = window as unknown as {
      okxwallet?: { request: (a: { method: string }) => Promise<string[]> };
      ethereum?: { request: (a: { method: string }) => Promise<string[]> };
    };
    const prov = w.okxwallet || w.ethereum;
    if (!prov) return null;
    try {
      const accs = await prov.request({ method: 'eth_requestAccounts' });
      if (accs?.[0]) {
        const addr = accs[0] as Address;
        setAccount(addr);
        return addr;
      }
    } catch {
      return null;
    }
    return null;
  }

  function jumpToWorkspace(nextTab: 'verify' | 'lock' | 'harvest') {
    setTab(nextTab);
    document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth' });
  }

  function handleCopy(addr: string) {
    navigator.clipboard.writeText(addr);
    setCopiedAddr(addr);
    setTimeout(() => setCopiedAddr(null), 1600);
  }

  return (
    <div className="min-h-screen bg-[#FAFAFB] text-[#0F1115]">
      {/* Sticky Weir floating pill navbar with top canvas veil (prevents scroll bleed above pill) */}
      <header className="sticky top-0 z-40 bg-gradient-to-b from-[#FAFAFB] via-[#FAFAFB]/92 to-transparent pb-2 pt-3">
        <div className="mx-auto max-w-[1160px] px-4 sm:px-8">
        <nav className="weir-pill-nav flex h-[50px] items-center justify-between rounded-full px-3 pl-4 sm:px-3.5 sm:pl-5">
          <a href="#" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.02em] text-[#0F1115]">
            <AshlatchMark />
            <span>Ashlatch</span>
          </a>

          <div className="hidden items-center gap-7 text-[13px] font-medium text-[#5F6672] md:flex">
            <a href="#how-it-works" className="transition hover:text-[#0F1115]">
              How it works
            </a>
            <button
              type="button"
              onClick={() => jumpToWorkspace('verify')}
              className="cursor-pointer transition hover:text-[#0F1115]"
            >
              Verify
            </button>
            <button
              type="button"
              onClick={() => jumpToWorkspace('harvest')}
              className="cursor-pointer transition hover:text-[#0F1115]"
            >
              Harvest
            </button>
            <a href="#security" className="transition hover:text-[#0F1115]">
              Security
            </a>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F5F7] px-2.5 py-1 font-mono-tech text-[11px] text-[#475569]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
              <span className="hidden sm:inline">X Layer ·</span>{' '}
              {telemetry ? `#${telemetry.blockNumber.toLocaleString()}` : '196'}
            </span>
            <button
              type="button"
              onClick={handleConnectWallet}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0F1115] px-3.5 py-1.5 text-[12px] font-medium text-white transition hover:bg-[#232730]"
            >
              <Wallet className="h-3.5 w-3.5" />
              {account ? shortHex(account, 4, 4) : 'Connect'}
            </button>
          </div>
        </nav>
        </div>
      </header>

      <main>
        {/* HERO — Asymmetric 5/7 Weir institutional split */}
        <section className="mx-auto max-w-[1160px] px-6 pb-14 pt-8 sm:px-8 sm:pb-16 sm:pt-16">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5">
              <h1 className="font-display text-[42px] font-medium leading-[1.04] tracking-[-0.035em] text-[#0F1115] sm:text-[62px]">
                Burn your LP.
                <br />
                Keep the fees forever.
              </h1>

              <p className="mt-5 text-[15.5px] leading-[1.6] text-[#5F6672]">
                Ashlatch is an immutable Uniswap V3 liquidity latch on X Layer mainnet. Seal LP principal under a
                32-byte <span className="whitespace-nowrap font-mono-tech text-[13.5px] text-[#0F1115]">SLH-DSA-128s</span>{' '}
                cold root and harvest fees gaslessly under{' '}
                <span className="whitespace-nowrap font-mono-tech text-[13.5px] text-[#0F1115]">ML-DSA-65</span> — zero{' '}
                <span className="whitespace-nowrap font-mono-tech text-[13.5px] text-[#0F1115]">ecrecover</span>, zero
                admin keys.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => jumpToWorkspace('lock')}
                  className="cursor-pointer rounded-full bg-[#0F1115] px-6 py-3 text-[14px] font-medium text-white transition hover:bg-[#232730]"
                >
                  Lock a position
                </button>
                <button
                  type="button"
                  onClick={() => jumpToWorkspace('verify')}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-[14px] font-medium text-[#2563EB] transition hover:text-[#1D4ED8]"
                >
                  Inspect any tokenId
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {/* 2x2 real live X Layer verification proof grid */}
              <div className="mt-8 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-[#E2E8F0] pt-6">
                <div>
                  <div className="text-[14px] font-semibold text-[#0F1115] tabular">
                    {telemetry ? telemetry.v3TotalSupply.toLocaleString() : '87,422+'} LP NFTs
                  </div>
                  <div className="text-[12px] text-[#64748B]">X Layer Uniswap V3</div>
                </div>
                <div>
                  <div className="text-[14px] font-semibold text-[#0F1115]">FIPS 204 + 205</div>
                  <div className="text-[12px] text-[#64748B]">Native 0x0100 &amp; 0x0101</div>
                </div>
                <div>
                  <div className="text-[14px] font-semibold text-[#0F1115]">2.5% / 5.0% cut</div>
                  <div className="text-[12px] text-[#64748B]">On fees · 0% principal</div>
                </div>
                <div>
                  <div className="text-[14px] font-semibold text-[#0F1115]">0 ecrecover calls</div>
                  <div className="text-[12px] text-[#64748B]">ECDSA-independent</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <TopologyHero blockNumber={telemetry?.blockNumber ?? null} />
            </div>
          </div>
        </section>

        {/* 4-STEP INTERACTIVE PROTOCOL WALKTHROUGH */}
        <ProtocolWalkthrough />

        {/* OPERATE WORKSPACE */}
        <Workspace
          activeTab={tab}
          onTabChange={setTab}
          account={account}
          onConnectWallet={handleConnectWallet}
          contractDeployed={telemetry?.contractDeployed ?? false}
          v3TotalSupply={telemetry?.v3TotalSupply ?? null}
        />

        {/* SECURITY & CONTRACT SPECIFICATION ("Built to be boring.") */}
        <section id="security" className="mx-auto max-w-[1160px] px-6 py-20 sm:px-8 sm:py-24">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-white px-3 py-1 text-[12px] font-medium text-[#475569]">
                <Shield className="h-3.5 w-3.5 text-[#2563EB]" />
                Immutable Security Architecture
              </div>
              <h2 className="mt-4 font-display text-[34px] font-medium leading-[1.12] tracking-[-0.03em] text-[#0F1115]">
                Built to be boring.
              </h2>
              <p className="mt-4 text-[15px] leading-[1.6] text-[#5F6672]">
                Liquidity lockers should never depend on an upgradeable proxy, an admin multisig, or a classical ECDSA
                key exposed on day one. Ashlatch is a single immutable Solidity 0.8.28 contract with pull-based protocol
                fees swept only by an immutable{' '}
                <span className="whitespace-nowrap font-mono-tech text-[13px] text-[#0F1115]">SLH-DSA-128s</span> root.
              </p>

              <div className="mt-6 divide-y divide-[#E5E7EB] border-y border-[#E5E7EB]">
                {INVARIANTS.map(([idx, text]) => (
                  <div key={idx} className="flex items-start gap-3 py-3 text-[13px] text-[#334155]">
                    <span className="font-mono-tech text-[11px] font-medium text-[#2563EB] pt-0.5">{idx}</span>
                    <span>
                      {text.includes('ERC-20s') ? (
                        <>
                          Balance-delta accounting for fee-on-transfer and void-return{' '}
                          <span className="whitespace-nowrap">ERC-20s</span>
                        </>
                      ) : (
                        text
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="weir-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#F1F3F5] px-6 py-4">
                  <span className="text-[13px] font-semibold text-[#0F1115]">
                    X Layer Mainnet (Chain ID 196) Contract Directory
                  </span>
                  <span className="font-mono-tech text-[11px] text-[#6B7280]">42-char EIP-55</span>
                </div>
                <div className="divide-y divide-[#F1F3F5]">
                  {[
                    ['Ashlatch Core', ASHLATCH_ADDRESS, telemetry?.contractDeployed ? 'Live' : 'Deterministic'],
                    ['ML-DSA-65 Precompile', XLAYER_CONTRACTS.mlDsaPrecompile, 'FIPS 204'],
                    ['SLH-DSA-128s Precompile', XLAYER_CONTRACTS.slhDsaPrecompile, 'FIPS 205'],
                    ['Uniswap V3 PositionManager', XLAYER_CONTRACTS.positionManager, 'LP NFTs'],
                    ['X Layer EoaPolicy', XLAYER_CONTRACTS.eoaPolicy, 'ECDSA Policy'],
                    ['X Layer PQSBT', XLAYER_CONTRACTS.pqsbt, '2.5% Tier'],
                  ].map(([label, addr, tag]) => (
                    <div
                      key={label}
                      className="flex flex-wrap items-center justify-between gap-2 px-6 py-3.5 sm:flex-nowrap"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#0F1115]">{label}</div>
                        <div className="mt-0.5 break-all font-mono-tech text-[11px] text-[#5F6672]">{addr}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <span className="w-[88px] rounded-full bg-[#F4F5F7] py-0.5 text-center font-mono-tech text-[10px] text-[#475569]">
                          {tag}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(addr)}
                          className="cursor-pointer text-[#64748B] transition hover:text-[#0F1115]"
                          aria-label={`Copy ${label} address`}
                        >
                          {copiedAddr === addr ? (
                            <Check className="h-3.5 w-3.5 text-[#059669]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <a
                          href={`${XLAYER_EXPLORER}/address/${addr}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#2563EB] hover:text-[#1D4ED8]"
                          aria-label={`View ${label} on OKX Explorer`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Verified Mainnet Execution Ledger */}
              <div className="weir-card mt-6 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F3F5] px-6 py-4">
                  <span className="text-[13px] font-semibold text-[#0F1115]">
                    Verified X Layer Mainnet Proof Ledger (USDG / WOKB 0.05%)
                  </span>
                  <a
                    href={`https://repo.sourcify.dev/196/${ASHLATCH_ADDRESS}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 font-mono-tech text-[10px] font-medium text-[#059669] hover:underline"
                  >
                    Sourcify exact_match
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <div className="divide-y divide-[#F1F3F5]">
                  {MAINNET_PROOFS.map(([label, txHash, algo]) => (
                    <div
                      key={txHash}
                      className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 sm:flex-nowrap"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[#0F1115]">{label}</div>
                        <div className="font-mono-tech text-[11px] text-[#5F6672]">{shortHex(txHash, 12, 10)}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <span className="rounded-full bg-[#F4F5F7] px-2.5 py-0.5 font-mono-tech text-[10px] text-[#475569]">
                          {algo}
                        </span>
                        <a
                          href={`${XLAYER_EXPLORER}/tx/${txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#2563EB] hover:text-[#1D4ED8]"
                          aria-label={`View ${label} transaction on OKX Explorer`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#ECEEF2] bg-white">
        <div className="mx-auto flex max-w-[1160px] flex-col items-start justify-between gap-4 px-6 py-8 text-[12px] text-[#64748B] sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-center gap-2.5">
            <AshlatchMark />
            <span className="font-medium text-[#0F1115]">Ashlatch</span>
            <span>· Immutable Dual-PQ Uniswap V3 LP Latch on X Layer (Chain 196)</span>
          </div>
          <div className="text-[11px] text-[#64748B]">
            MIT License · Built with okx/xlayer-sdk (MIT/Apache-2.0), @noble/post-quantum (MIT), Uniswap V3
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
