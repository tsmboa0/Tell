// Perps charts: price with the liquidations under it, the liquidation ladder (where leverage would be wiped out), and
// a ruler that shows how far one position is from its liquidation level.
import { area, curveMonotoneX, line, scaleLinear, scaleSqrt, scaleTime } from "d3";
import { useMemo, useRef, useState } from "react";
import { usd } from "../lib/format";

export const fmtPx = (p: number | null | undefined) =>
  p == null || !Number.isFinite(p) ? "–" : p >= 1000 ? `$${Math.round(p).toLocaleString("en-US")}` : p >= 1 ? `$${p.toFixed(2)}` : `$${p.toPrecision(3)}`;
export const RISK = {
  high: { label: "High risk", cls: "bg-crit/12 text-crit ring-crit/35", bar: "bg-crit" },
  medium: { label: "Medium risk", cls: "bg-heat-2/12 text-heat-2 ring-heat-2/30", bar: "bg-heat-2" },
  low: { label: "Low risk", cls: "bg-good/10 text-good ring-good/30", bar: "bg-good" },
} as const;

export interface PricePt { t: string; p: number; vol: number; liq_long: number; liq_short: number }
const fmtHour = (t: string) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });

/** Hourly price, with liquidations as bars underneath: longs wiped out hang down (blue), shorts stand up (rose). */
export function PriceLiqChart({ points, marks = [], height = 280 }: { points: PricePt[]; marks?: Array<{ day: string; n: number }>; height?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 760, H = height, P = { l: 56, r: 14, t: 16, b: 24 }, band = 58;
  const pts = useMemo(() => points.filter((p) => p.p > 0), [points]);
  const m = useMemo(() => {
    const ts = pts.map((p) => new Date(p.t).getTime());
    const x = scaleTime().domain([ts[0] ?? 0, ts[ts.length - 1] ?? 1]).range([P.l, W - P.r]);
    const lo = Math.min(...pts.map((p) => p.p)), hi = Math.max(...pts.map((p) => p.p)); const pad = (hi - lo) * 0.08 || hi * 0.01;
    const floor = H - P.b - band - 10;
    const y = scaleLinear().domain([lo - pad, hi + pad]).range([floor, P.t]);
    const maxLiq = Math.max(1, ...pts.map((p) => Math.max(p.liq_long, p.liq_short)));
    const base = H - P.b - band / 2;
    const ly = scaleSqrt().domain([0, maxLiq]).range([0, band / 2 - 2]);   // sqrt, so one huge hour doesn't flatten the rest
    const xs = (p: PricePt) => x(new Date(p.t));
    return {
      x, y, xs, base, ly, floor, maxLiq,
      path: line<PricePt>().x(xs).y((p) => y(p.p)).curve(curveMonotoneX)(pts) ?? "",
      fill: area<PricePt>().x(xs).y0(floor).y1((p) => y(p.p)).curve(curveMonotoneX)(pts) ?? "",
      bw: Math.max(1.2, ((W - P.l - P.r) / Math.max(1, pts.length)) * 0.72),
    };
  }, [pts, H]);
  if (pts.length < 2) return <p className="py-10 text-center text-sm text-fg-3">Not enough trades yet to draw the price.</p>;
  const hp = hover != null ? pts[hover] : null;
  const onMove = (e: React.MouseEvent) => {
    const b = ref.current!.getBoundingClientRect(); const px = ((e.clientX - b.left) / b.width) * W;
    let best = 0, bd = Infinity; pts.forEach((p, i) => { const d = Math.abs(m.xs(p) - px); if (d < bd) { bd = d; best = i; } }); setHover(best);
  };
  const t0 = new Date(pts[0]!.t).getTime(), t1 = new Date(pts[pts.length - 1]!.t).getTime();
  const shown = marks.map((k) => ({ ...k, t: new Date(`${k.day}T12:00:00Z`).getTime() })).filter((k) => k.t >= t0 && k.t <= t1);
  return (
    <div className="relative">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Hourly price with liquidations underneath">
        <defs><linearGradient id="pxfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity="0.18" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
        {m.y.ticks(4).map((v) => (
          <g key={v}><line x1={P.l} x2={W - P.r} y1={m.y(v)} y2={m.y(v)} stroke="var(--line)" strokeDasharray="2 5" />
            <text x={P.l - 8} y={m.y(v) + 3} textAnchor="end" className="fill-fg-3 text-[10px]">{fmtPx(v)}</text></g>
        ))}
        {m.x.ticks(6).map((d) => <text key={d.getTime()} x={m.x(d)} y={H - 6} textAnchor="middle" className="fill-fg-3 text-[10px]">{d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</text>)}
        {shown.map((k) => (
          <g key={k.n}><line x1={m.x(k.t)} x2={m.x(k.t)} y1={P.t} y2={m.floor} stroke="var(--accent)" strokeOpacity={0.35} strokeDasharray="3 4" />
            <circle cx={m.x(k.t)} cy={P.t + 2} r={8} fill="var(--surface)" stroke="var(--accent)" strokeOpacity={0.7} />
            <text x={m.x(k.t)} y={P.t + 5.5} textAnchor="middle" className="fill-accent text-[10px] font-semibold">{k.n}</text></g>
        ))}
        <path d={m.fill} fill="url(#pxfill)" />
        <path d={m.path} fill="none" stroke="var(--accent)" strokeWidth={1.8} />
        {/* liquidation band */}
        <line x1={P.l} x2={W - P.r} y1={m.base} y2={m.base} stroke="var(--line-2)" />
        <text x={P.l - 8} y={m.base - 8} textAnchor="end" className="fill-no text-[9px]">shorts</text>
        <text x={P.l - 8} y={m.base + 14} textAnchor="end" className="fill-yes text-[9px]">longs</text>
        {pts.map((p, i) => (
          <g key={i}>
            {p.liq_short > 0 && <rect x={m.xs(p) - m.bw / 2} y={m.base - m.ly(p.liq_short)} width={m.bw} height={m.ly(p.liq_short)} fill="var(--no)" opacity={hover === i ? 1 : 0.75} rx={0.6} />}
            {p.liq_long > 0 && <rect x={m.xs(p) - m.bw / 2} y={m.base + 1} width={m.bw} height={m.ly(p.liq_long)} fill="var(--yes)" opacity={hover === i ? 1 : 0.75} rx={0.6} />}
          </g>
        ))}
        {hp && (
          <g><line x1={m.xs(hp)} x2={m.xs(hp)} y1={P.t} y2={H - P.b} stroke="var(--line-2)" />
            <circle cx={m.xs(hp)} cy={m.y(hp.p)} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} /></g>
        )}
      </svg>
      {hp && (
        <div className="pointer-events-none absolute top-2 z-10 w-48 rounded-lg border border-line-2 bg-surface/95 px-3 py-2 text-xs shadow-xl"
          style={{ left: `calc(${(m.xs(hp) / W) * 100}% + ${m.xs(hp) / W > 0.68 ? -204 : 12}px)` }}>
          <div className="text-fg-3">{fmtHour(hp.t)} UTC</div>
          <div className="mt-1 flex justify-between"><span className="text-accent">Price</span><span className="num text-fg">{fmtPx(hp.p)}</span></div>
          <div className="flex justify-between"><span className="text-fg-2">Volume</span><span className="num text-fg">{usd(hp.vol)}</span></div>
          <div className="flex justify-between"><span className="text-yes">Longs liquidated</span><span className="num text-fg">{usd(hp.liq_long)}</span></div>
          <div className="flex justify-between"><span className="text-no">Shorts liquidated</span><span className="num text-fg">{usd(hp.liq_short)}</span></div>
        </div>
      )}
    </div>
  );
}

/** Where open leverage would be wiped out: estimated liquidation dollars at each price level around the price. */
export function LiqLadder({ rows, price }: { rows: Array<{ lo: number; hi: number; long: number; short: number }>; price: number }) {
  const maxV = Math.max(1, ...rows.flatMap((r) => [r.long, r.short]));
  const sorted = [...rows].reverse();
  const [hover, setHover] = useState<number | null>(null);
  const hr = hover != null ? sorted[hover] : null;
  return (
    <div>
      <div className="grid grid-cols-[68px_1fr_1fr] pb-1.5 text-[9.5px] uppercase tracking-[0.12em] text-fg-3"><span>Price</span><span className="pr-2 text-right text-yes/80">Longs</span><span className="pl-2 text-no/80">Shorts</span></div>
      <div onMouseLeave={() => setHover(null)}>
        {sorted.map((r, i) => {
          const now = price >= r.lo && price < r.hi; const mid = (r.lo + r.hi) / 2;
          return (
            <div key={r.lo} onMouseEnter={() => setHover(i)} className={`grid h-[11px] grid-cols-[68px_1fr_1fr] items-center rounded-sm ${now ? "bg-accent/10" : hover === i ? "bg-white/[0.03]" : ""}`}>
              <span className={`num text-[9.5px] leading-none ${now ? "font-semibold text-accent" : "text-fg-3"}`}>{now ? `now ${fmtPx(price)}` : i % 3 === 0 ? fmtPx(mid) : ""}</span>
              <div className="flex justify-end border-r border-white/10 pr-px"><div className="h-[7px] rounded-l-[2px] bg-yes/75" style={{ width: `${(r.long / maxV) * 100}%` }} /></div>
              <div className="flex pl-px"><div className="h-[7px] rounded-r-[2px] bg-no/75" style={{ width: `${(r.short / maxV) * 100}%` }} /></div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 h-4 text-[11px] text-fg-3">
        {hr ? <>At {fmtPx(hr.lo)}–{fmtPx(hr.hi)}: <span className="text-yes">{usd(hr.long)}</span> of longs and <span className="text-no">{usd(hr.short)}</span> of shorts would be liquidated.</> : "Hover a level. Estimated from open Jupiter positions' entry and leverage."}
      </div>
    </div>
  );
}

/** One position's distance to liquidation: the liquidation level on the left, safety to the right. */
export function LiqRuler({ side, entry, liq, price, size = "md" }: { side: "long" | "short"; entry: number | null; liq: number | null; price: number | null; size?: "sm" | "md" }) {
  if (!liq || !price) return <div className="text-[11px] text-fg-3">Liquidation level not published by this venue.</div>;
  const far = side === "long" ? Math.max(entry ?? price, price) : Math.min(entry ?? price, price);
  const span = Math.abs(far - liq) * 1.18 || Math.abs(liq) * 0.1;
  const pos = (v: number) => Math.max(0, Math.min(1, (side === "long" ? v - liq : liq - v) / span));
  const dist = Math.abs(price - liq) / price;
  const risk = dist < 0.03 ? "high" : dist < 0.08 ? "medium" : "low";
  const sm = size === "sm";
  return (
    <div>
      <div className={`relative ${sm ? "h-1.5" : "h-2"} rounded-full bg-gradient-to-r from-crit/50 via-heat-2/20 to-good/15`}>
        {entry != null && <span className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-fg-3" style={{ left: `${pos(entry) * 100}%` }} title={`Entry ${fmtPx(entry)}`} />}
        <span className="absolute top-1/2 h-3.5 w-0.5 -translate-y-1/2 rounded bg-crit" style={{ left: 0 }} />
        <span className={`absolute top-1/2 ${sm ? "size-2.5" : "size-3"} -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface ${RISK[risk].bar} shadow-[0_0_8px_rgba(255,255,255,0.25)]`} style={{ left: `${pos(price) * 100}%` }} />
      </div>
      {!sm && (
        <div className="relative mt-1.5 h-3.5 text-[10px]">
          <span className="num absolute left-0 text-crit">Liq {fmtPx(liq)}</span>
          {entry != null && pos(entry) > 0.22 && pos(entry) < 0.8 && <span className="num absolute -translate-x-1/2 text-fg-3" style={{ left: `${pos(entry) * 100}%` }}>entry</span>}
          <span className="num absolute right-0 text-fg-2">{(dist * 100).toFixed(1)}% away</span>
        </div>
      )}
    </div>
  );
}
