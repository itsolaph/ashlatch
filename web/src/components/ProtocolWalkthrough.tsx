import { useState } from 'react';
import { ArrowRight, Check, Flame, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';

const STEPS = [
  {
    num: '01',
    title: 'Seal with proof-of-possession',
    desc: 'Transfer any Uniswap V3 LP NFT into immutable Ashlatch. The lock call verifies a 7,856-byte SLH-DSA-128s signature so the cold root is proven live and OKX Explorer stamps the Post-Quantum badge on tx #1.',
    badge: 'SLH-DSA-128s · 0x786C…0101',
    cardTitle: 'Seal LP Position',
    cardTag: 'Burn & Earn',
    rows: [
      { label: 'Uniswap V3 NFT', value: '0x315e…38Ae (liquidity > 0)' },
      { label: 'Principal exit', value: 'unlockTime = 0 (irreversible)' },
      { label: 'Cold root slot', value: 'bytes32 slhPk (1 slot)' },
      { label: 'Creator fee tier', value: '2.5% PQSBT/EoaPolicy · 5.0% std' },
    ],
    footer: 'Explorer stamps PQ badge immediately on lock()',
  },
  {
    num: '02',
    title: 'Publish verifiable proof',
    desc: 'Traders and callers inspect any tokenId directly on X Layer mainnet: permanent burn vs term-latch expiry, live Uniswap V3 liquidity, accrued uncollected fees, and zero-admin contract invariants.',
    badge: 'Zero Indexer · On-Chain State',
    cardTitle: 'Public Lock Certificate',
    cardTag: 'Verified Immutable',
    rows: [
      { label: 'Custody check', value: 'ownerOf(tokenId) == Ashlatch' },
      { label: 'Admin / Proxy', value: 'None — 0x0 upgrade path' },
      { label: 'ecrecover in IR', value: '0 calls (survives EoaPolicy)' },
      { label: 'Accrued LP fees', value: 'Live NPM.positions(tokenId)' },
    ],
    footer: 'Shareable ?tokenId= verification link for every pool',
  },
  {
    num: '03',
    title: 'Harvest trading fees gaslessly',
    desc: 'Sign a domain-separated digest in browser with your ML-DSA-65 harvest key naming any fresh wallet. Any relayer submits harvest() — works cleanly even after EoaPolicy disables ECDSA.',
    badge: 'ML-DSA-65 · 0x786C…0100',
    cardTitle: 'Gasless Fee Harvest',
    cardTag: 'Relayer Ready',
    rows: [
      { label: 'Signature payload', value: 'pk(1952) || sig(3309) || digest' },
      { label: 'Recipient binding', value: 'Locked inside signed digest' },
      { label: 'Partial harvest', value: 'amount0Max / amount1Max guards' },
      { label: 'Protocol cut', value: 'Pull-accrued (never DoS creator)' },
    ],
    footer: 'Pays 97.5% (PQ verified) or 95.0% straight to fresh wallet',
  },
  {
    num: '04',
    title: 'Survive key loss or ECDSA retirement',
    desc: 'Your 32-byte hash-based SLH-DSA-128s cold key sits offline with zero lattice assumptions. Rotate a lost browser ML-DSA key, extend a Term-Latch, burnForever(), or withdraw principal once expired.',
    badge: 'FIPS 205 Cold Root',
    cardTitle: 'Cold Root Lifecycle',
    cardTag: 'Hash-Based Fallback',
    rows: [
      { label: 'rotateHarvestKey()', value: 'Replaces keccak256(mlDsaPk)' },
      { label: 'extendLock()', value: 'Pushes Term-Latch unlock forward' },
      { label: 'burnForever()', value: 'Converts Term-Latch -> permanent' },
      { label: 'withdraw()', value: 'Term-Latch only after expiry' },
    ],
    footer: 'Monotonic nonces never reset — zero replay across re-locks',
  },
] as const;

export function ProtocolWalkthrough() {
  const [active, setActive] = useState(0);
  const step = STEPS[active];

  return (
    <section id="how-it-works" className="mx-auto max-w-[1160px] px-6 py-20 sm:px-8 sm:py-24">
      <div className="max-w-[660px]">
        <h2 className="font-display text-[34px] font-medium leading-[1.12] tracking-[-0.03em] text-[#0F1115] sm:text-[42px]">
          One lock.
          <br />
          <span className="text-[#5F6672]">Four post-quantum guarantees.</span>
        </h2>
        <p className="mt-4 text-[15px] leading-[1.6] text-[#5F6672]">
          Burning LP to <span className="font-mono-tech text-[13px] text-[#0F1115]">0xdead</span> destroys creator
          fees forever; locking LP to an ECDSA EOA binds your revenue stream to a key that breaks once{' '}
          <span className="font-mono-tech text-[13px] text-[#0F1115]">EoaPolicy</span> retires ECDSA. Ashlatch
          decouples principal permanence from fee collection using both native X Layer precompiles.
        </p>
      </div>

      <div className="mt-12 grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
        {/* Left 5 cols: Weir vertical stepper with accessible inactive contrast */}
        <div className="relative lg:col-span-5">
          <div className="absolute bottom-6 left-[11px] top-6 w-[1px] bg-[#DCE1EA]" aria-hidden="true" />
          <div
            className="absolute left-[11px] top-6 w-[2px] bg-[#2563EB] transition-all duration-300"
            style={{ height: `${(active / (STEPS.length - 1)) * 78 + 8}%` }}
            aria-hidden="true"
          />

          <div className="space-y-4">
            {STEPS.map((s, idx) => {
              const isSelected = idx === active;
              const isPassed = idx < active;
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => setActive(idx)}
                  className={`group relative flex w-full cursor-pointer items-start gap-4 rounded-2xl p-3 pl-0 text-left transition focus:outline-none ${
                    isSelected ? 'bg-white pr-4 shadow-xs ring-1 ring-[rgba(15,23,42,0.06)]' : 'hover:bg-white/60 pr-4'
                  }`}
                >
                  <div className="relative z-10 mt-1 flex h-[23px] w-[23px] shrink-0 items-center justify-center rounded-full bg-[#FAFAFB]">
                    <span
                      className={`h-2.5 w-2.5 rounded-full transition-all ${
                        isSelected
                          ? 'bg-[#2563EB] ring-4 ring-[#2563EB]/20'
                          : isPassed
                            ? 'bg-[#2563EB]'
                            : 'border border-[#9CA3AF] bg-white group-hover:border-[#0F1115]'
                      }`}
                    />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`font-mono-tech text-[11px] font-medium ${
                          isSelected ? 'text-[#2563EB]' : 'text-[#64748B]'
                        }`}
                      >
                        {s.num}
                      </span>
                      <span
                        className={`text-[15px] font-medium transition ${
                          isSelected ? 'text-[#0F1115]' : 'text-[#475569] group-hover:text-[#0F1115]'
                        }`}
                      >
                        {s.title}
                      </span>
                    </div>
                    <p
                      className={`mt-1.5 text-[13.5px] leading-[1.55] transition ${
                        isSelected ? 'text-[#475569]' : 'text-[#64748B]'
                      }`}
                    >
                      {s.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right 7 cols: single persistent elevated Weir card aligned flush to Step 01 */}
        <div className="flex justify-center lg:col-span-7 lg:sticky lg:top-24">
          <div className="weir-card w-full max-w-[448px] p-6">
            <div className="flex items-center justify-between border-b border-[#F1F3F5] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                  {active === 0 && <Flame className="h-4 w-4" />}
                  {active === 1 && <ShieldCheck className="h-4 w-4" />}
                  {active === 2 && <KeyRound className="h-4 w-4" />}
                  {active === 3 && <RefreshCw className="h-4 w-4" />}
                </span>
                <div>
                  <div className="text-[14px] font-semibold text-[#0F1115]">{step.cardTitle}</div>
                  <div className="font-mono-tech text-[11px] text-[#6B7280]">{step.badge}</div>
                </div>
              </div>
              <span className="rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 font-mono-tech text-[11px] font-medium text-[#059669]">
                {step.cardTag}
              </span>
            </div>

            <div className="mt-4 divide-y divide-[#ECEEF2] rounded-xl border border-[#ECEEF2] bg-[#FAFAFB]">
              {step.rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="text-[12px] text-[#5F6672]">{row.label}</span>
                  <span className="text-right font-mono-tech text-[12px] font-medium text-[#0F1115]">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center gap-1.5 text-[12px] text-[#059669]">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{step.footer}</span>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#F1F3F5] pt-4">
              <div className="flex gap-1.5">
                {STEPS.map((s, idx) => (
                  <button
                    key={s.num}
                    type="button"
                    aria-label={`Step ${s.num}`}
                    onClick={() => setActive(idx)}
                    className={`h-1.5 cursor-pointer rounded-full transition-all ${
                      idx === active ? 'w-6 bg-[#2563EB]' : 'w-1.5 bg-[#D1D5DB]'
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setActive((prev) => (prev + 1) % STEPS.length)}
                className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[#2563EB] hover:underline"
              >
                Next step
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
