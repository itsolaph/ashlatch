import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Play, ShieldCheck } from 'lucide-react';
import { XLAYER_RPC } from '../lib/constants';
import { runLivePrecompileProbe, type LivePrecompileProbe } from '../lib/pqc';

interface Props {
  blockNumber: bigint | null;
}

export function TopologyHero({ blockNumber }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<LivePrecompileProbe | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(rect.width, 320);
      const h = Math.max(rect.height, 440);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Subtle architectural coordinate grid
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.055)';
      ctx.lineWidth = 1;
      const step = 40;
      for (let x = 20; x < w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 20; y < h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Deterministic PRNG for high-contrast engraved cobalt halftone clusters
      let seed = 1962027;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };

      const clusters = [
        { cx: w * 0.16, cy: h * 0.2, rx: 95, ry: 68, density: 0.92 },
        { cx: w * 0.84, cy: h * 0.22, rx: 105, ry: 74, density: 0.95 },
        { cx: w * 0.5, cy: h * 0.52, rx: 155, ry: 102, density: 0.85 },
        { cx: w * 0.15, cy: h * 0.82, rx: 90, ry: 62, density: 0.85 },
        { cx: w * 0.86, cy: h * 0.8, rx: 100, ry: 66, density: 0.9 },
      ];

      const pitch = 5.5;
      for (let gx = 10; gx < w - 10; gx += pitch) {
        for (let gy = 10; gy < h - 10; gy += pitch) {
          let field = 0;
          for (const c of clusters) {
            const dx = (gx - c.cx) / c.rx;
            const dy = (gy - c.cy) / c.ry;
            const d2 = dx * dx + dy * dy;
            if (d2 < 1.5) {
              field = Math.max(field, Math.exp(-d2 * 1.8) * c.density);
            }
          }
          if (field > 0.1 && rand() < field * 0.95) {
            const alpha = Math.min(0.92, 0.16 + field * 0.78);
            ctx.fillStyle = `rgba(37, 99, 235, ${alpha.toFixed(3)})`;
            const barH = field > 0.5 ? 4.4 : 2.6;
            ctx.fillRect(gx, gy, 2.4, barH);
          }
        }
      }

      // Dashed orbital routing trajectories linking the 4 perimeter nodes into the center card
      const arcs: Array<[number, number, number, number, number, number]> = [
        [w * 0.16, h * 0.2, w * 0.5, h * 0.05, w * 0.84, h * 0.22],
        [w * 0.16, h * 0.2, w * 0.28, h * 0.42, w * 0.5, h * 0.52],
        [w * 0.84, h * 0.22, w * 0.74, h * 0.44, w * 0.5, h * 0.52],
        [w * 0.15, h * 0.82, w * 0.34, h * 0.76, w * 0.5, h * 0.52],
        [w * 0.86, h * 0.8, w * 0.68, h * 0.75, w * 0.5, h * 0.52],
      ];
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.35)';
      ctx.lineWidth = 1.25;
      for (const [x1, y1, cx, cy, x2, y2] of arcs) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(cx, cy, x2, y2);
        ctx.stroke();
      }
      ctx.restore();

      for (const c of clusters) {
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#2563EB';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, 8.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    };

    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, []);

  const handleRunProbe = async () => {
    setProbing(true);
    setProbeError(null);
    try {
      const res = await runLivePrecompileProbe(XLAYER_RPC);
      setProbe(res);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : 'Precompile check failed');
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="relative min-h-[430px] w-full overflow-hidden rounded-[24px] border border-[rgba(15,23,42,0.08)] bg-[#F5F7FB]">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />

      {/* Floating live verification card with docked precompile telemetry footer */}
      <div className="relative z-10 flex h-full min-h-[430px] items-center justify-center p-4 sm:p-8">
        <div className="weir-card w-full max-w-[404px] overflow-hidden">
          <div className="p-5">
            <div className="flex items-center justify-between border-b border-[#F1F3F5] pb-3.5">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    probe ? 'bg-[#059669]' : 'bg-[#2563EB] cobalt-halo'
                  }`}
                />
                <span className="text-[13px] font-medium text-[#0F1115]">
                  {probing
                    ? 'Signing & verifying on chain 196…'
                    : probe
                      ? 'Both precompiles verified live'
                      : 'X Layer live PQ precompiles'}
                </span>
              </div>
              <span className="font-mono-tech text-[11px] text-[#6B7280]">
                #{probe ? probe.blockNumber.toLocaleString() : blockNumber ? blockNumber.toLocaleString() : '196'}
              </span>
            </div>

            <div className="mt-4 space-y-2.5">
              <div className="weir-well px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#0F1115]">
                    <span className="whitespace-nowrap">ML-DSA-65</span> · Harvest key
                  </span>
                  {probe ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 font-mono-tech text-[10px] font-medium text-[#059669]">
                      <CheckCircle2 className="h-3 w-3" />
                      0x…01 PASS
                    </span>
                  ) : (
                    <span className="font-mono-tech text-[11px] text-[#6B7280]">5,293 B</span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 font-mono-tech text-[11px] text-[#5F6672]">
                  <span className="min-w-0 truncate">
                    {probe ? `pk ${probe.mlDsa.pubKeyPrefix}` : 'pk(1952)||sig(3309)||msg'}
                  </span>
                  <span className="shrink-0 whitespace-nowrap">
                    {probe ? `${probe.mlDsa.gasEstimate.toLocaleString()} gas · ${probe.mlDsa.elapsedMs}ms` : '0x786C…0100'}
                  </span>
                </div>
              </div>

              <div className="weir-well px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#0F1115]">
                    <span className="whitespace-nowrap">SLH-DSA-128s</span> · Cold root
                  </span>
                  {probe ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 font-mono-tech text-[10px] font-medium text-[#059669]">
                      <CheckCircle2 className="h-3 w-3" />
                      0x…01 PASS
                    </span>
                  ) : (
                    <span className="font-mono-tech text-[11px] text-[#6B7280]">7,920 B</span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 font-mono-tech text-[11px] text-[#5F6672]">
                  <span className="min-w-0 truncate">
                    {probe ? `pk ${probe.slhDsa.pubKeyHex.slice(0, 14)}…` : 'pk(32)||msg(32)||sig(7856)'}
                  </span>
                  <span className="shrink-0 whitespace-nowrap">
                    {probe
                      ? `${probe.slhDsa.gasEstimate.toLocaleString()} gas · ${probe.slhDsa.elapsedMs}ms`
                      : '0x786C…0101'}
                  </span>
                </div>
              </div>
            </div>

            {probe && (
              <div className="mt-3 flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] px-3 py-2 font-mono-tech text-[11px] text-[#5F6672]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
                  1-bit tamper check
                </span>
                <span className="text-[#059669]">
                  {probe.mlDsa.tamperedRejected && probe.slhDsa.tamperedRejected ? 'both returned 0x…00' : 'unexpected'}
                </span>
              </div>
            )}

            {probeError && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{probeError}</p>
            )}

            <div className="mt-4 flex items-center justify-between border-t border-[#F1F3F5] pt-3.5">
              <span className="font-mono-tech text-[11px] text-[#6B7280]">xlayer-pqc · zero ecrecover</span>
              <button
                type="button"
                onClick={handleRunProbe}
                disabled={probing}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#0F1115] transition hover:border-[#0F1115] disabled:opacity-60"
              >
                {probing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3 w-3 fill-current" />}
                {probing ? 'Verifying…' : probe ? 'Re-run live check' : 'Run live check'}
              </button>
            </div>
          </div>

          {/* Docked schematic precompile metadata strip (replaces detached floating pills) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEEF2] bg-[#FAFAFB] px-5 py-2.5 font-mono-tech text-[10px] text-[#5F6672]">
            <span>FIPS 204 · 0x…0100</span>
            <span>FIPS 205 · 0x…0101</span>
            <span>NPM · 0x315e…38Ae</span>
          </div>
        </div>
      </div>
    </div>
  );
}
