// Market-page charts: smart money vs the crowd (two lines), key moments (annotated price strip), concentration.
import { area, curveMonotoneX, line, scaleLinear, scaleTime } from "d3";
import { useMemo, useRef, useState } from "react";
import { usd } from "../lib/format";
import type { LinePoint, Moment } from "./types";

const fmtDay = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Two lines: the share of skilled wallets' money on YES vs everyone else's, day by day. Hover for the numbers. */
/** "yes": share of money on YES (prediction markets). "long": share of money buying (perps). */
export function SmartCrowdLines({ points, height = 260, mode = "yes" }: { points: LinePoint[]; height?: number; mode?: "yes" | "long" }) {
  const perp = mode === "long";
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 760, H = height, P = { l: 40, r: 16, t: 14, b: 26 };
  const pts = useMemo(() => points.filter((p) => p.skilled != null || p.crowd != null), [points]);
  const m = useMemo(() => {
    const ts = pts.map((p) => new Date(`${p.d}T00:00:00Z`).getTime());
    const x = scaleTime().domain([ts[0] ?? Date.now() - 86400_000, ts[ts.length - 1] ?? Date.now()]).range([P.l, W - P.r]);
    const y = scaleLinear().domain([0, 1]).range([H - P.b, P.t]);
    const xs = (p: LinePoint) => x(new Date(`${p.d}T00:00:00Z`));
    const mk = (k: "skilled" | "crowd" | "price") => line<LinePoint>().defined((p) => p[k] != null).x(xs).y((p) => y(p[k]!)).curve(curveMonotoneX)(pts) ?? "";
    // shade between the lines where both exist
    const both = pts.filter((p) => p.skilled != null && p.crowd != null);
    const gap = area<LinePoint>().x(xs).y0((p) => y(p.crowd!)).y1((p) => y(p.skilled!)).curve(curveMonotoneX)(both) ?? "";
    return { x, y, xs, skilled: mk("skilled"), crowd: mk("crowd"), price: mk("price"), gap };
  }, [pts, H]);
  if (pts.length < 2) return <p className="py-10 text-center text-sm text-fg-3">Not enough history yet to draw the two lines.</p>;
  const lastBoth = [...pts].reverse().find((p) => p.skilled != null && p.crowd != null);
  const hp = hover != null ? pts[hover] : null;
  const onMove = (e: React.MouseEvent) => {
    const b = ref.current!.getBoundingClientRect(); const px = ((e.clientX - b.left) / b.width) * W;
    let best = 0, bd = Infinity; pts.forEach((p, i) => { const d = Math.abs(m.xs(p) - px); if (d < bd) { bd = d; best = i; } }); setHover(best);
  };
  const ahead = lastBoth ? (lastBoth.skilled! - lastBoth.crowd!) : 0;
  return (
    <div>
      {lastBoth && (
        <p className="mb-3 text-sm text-fg-2">
          {perp ? <>On the latest day <span className="num font-semibold text-accent">{Math.round(lastBoth.skilled! * 100)}%</span> of skilled traders' money was buying; everyone else: <span className="num font-semibold text-fg">{Math.round(lastBoth.crowd! * 100)}%</span>.</>
            : <>Today skilled wallets hold <span className="num font-semibold text-accent">{Math.round(lastBoth.skilled! * 100)}%</span> of their money on YES; everyone else holds <span className="num font-semibold text-fg">{Math.round(lastBoth.crowd! * 100)}%</span>.</>}
          {Math.abs(ahead) >= 0.1 ? <> Skilled money is <span className="text-fg">{ahead > 0 ? "more bullish" : "more bearish"}</span> by {Math.round(Math.abs(ahead) * 100)} points.</> : " The two broadly agree."}
        </p>
      )}
      <div className="relative">
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
          aria-label={perp ? "Share of money buying over time: skilled traders versus everyone else" : "Share of money on YES over time: skilled wallets versus everyone else"}>
          <defs>
            <linearGradient id="gapfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity="0.16" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0.02" /></linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <g key={v}><line x1={P.l} x2={W - P.r} y1={m.y(v)} y2={m.y(v)} stroke="var(--line)" strokeDasharray={v === 0.5 ? "0" : "2 5"} />
              <text x={P.l - 8} y={m.y(v) + 3} textAnchor="end" className="fill-fg-3 text-[10px]">{v * 100}%</text></g>
          ))}
          {m.x.ticks(6).map((d) => <text key={d.getTime()} x={m.x(d)} y={H - 6} textAnchor="middle" className="fill-fg-3 text-[10px]">{d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</text>)}
          <path d={m.gap} fill="url(#gapfill)" />
          <path d={m.price} fill="none" stroke="var(--fg-3)" strokeOpacity={0.35} strokeDasharray="3 4" strokeWidth={1} />
          <path d={m.crowd} fill="none" stroke="var(--fg-2)" strokeOpacity={0.85} strokeWidth={1.9} />
          <path d={m.skilled} fill="none" stroke="var(--accent)" strokeWidth={2.25} />
          {hp && (
            <g>
              <line x1={m.xs(hp)} x2={m.xs(hp)} y1={P.t} y2={H - P.b} stroke="var(--line-2)" />
              {hp.skilled != null && <circle cx={m.xs(hp)} cy={m.y(hp.skilled)} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />}
              {hp.crowd != null && <circle cx={m.xs(hp)} cy={m.y(hp.crowd)} r={3.5} fill="var(--fg-2)" stroke="var(--surface)" strokeWidth={2} />}
            </g>
          )}
        </svg>
        {hp && (
          <div className="pointer-events-none absolute top-2 z-10 w-44 rounded-lg border border-line-2 bg-surface/95 px-3 py-2 text-xs shadow-xl backdrop-blur"
            style={{ left: `calc(${(m.xs(hp) / W) * 100}% + ${m.xs(hp) / W > 0.7 ? -188 : 12}px)` }}>
            <div className="text-fg-3">{fmtDay(hp.d)}</div>
            <div className="mt-1 flex justify-between"><span className="text-accent">Skilled</span><span className="num text-fg">{hp.skilled == null ? "–" : `${Math.round(hp.skilled * 100)}%`}</span></div>
            <div className="flex justify-between"><span className="text-fg-2">Everyone else</span><span className="num text-fg">{hp.crowd == null ? "–" : `${Math.round(hp.crowd * 100)}%`}</span></div>
            {!perp && <div className="flex justify-between"><span className="text-fg-3">YES price</span><span className="num text-fg-2">{hp.price == null ? "–" : `${Math.round(hp.price * 100)}¢`}</span></div>}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-fg-3">
        <span><span className="mr-1.5 inline-block h-0.5 w-4 bg-accent align-middle" />{perp ? "Skilled traders (top 10% by realized PnL)" : "Skilled wallets (top 25% today)"}</span>
        <span><span className="mr-1.5 inline-block h-0.5 w-4 bg-fg-2 align-middle" />Everyone else</span>
        {!perp && <span><span className="mr-1.5 inline-block w-4 border-t border-dashed border-fg-3 align-middle" />YES price</span>}
        <span className="ml-auto">{perp ? "Share of each group's money buying (opening longs, closing shorts)" : "Share of each group's net money on YES"}</span>
      </div>
    </div>
  );
}

/** Key moments: the price line with numbered markers, and a legend that tells the story in order. */
export function MomentsStrip({ price, moments }: { price: Array<{ t: string; p: number }>; moments: Moment[] }) {
  const W = 1100, H = 150, P = { l: 36, r: 12, t: 14, b: 22 };
  const m = useMemo(() => {
    const ts = price.map((k) => new Date(k.t).getTime());
    const x = scaleTime().domain([ts[0] ?? Date.now() - 86400_000, ts[ts.length - 1] ?? Date.now()]).range([P.l, W - P.r]);
    const ps = price.map((k) => k.p); const lo = Math.min(...ps, 1), hi = Math.max(...ps, 0);
    const pad = Math.max(0.01, (hi - lo) * 0.15);
    const y = scaleLinear().domain([Math.max(0, lo - pad), Math.min(1, hi + pad)]).range([H - P.b, P.t]);
    const path = line<{ t: string; p: number }>().x((k) => x(new Date(k.t))).y((k) => y(k.p)).curve(curveMonotoneX)(price) ?? "";
    const fill = area<{ t: string; p: number }>().x((k) => x(new Date(k.t))).y0(H - P.b).y1((k) => y(k.p)).curve(curveMonotoneX)(price) ?? "";
    const at = (t: string) => { const tt = new Date(t).getTime(); let best = price[0]; for (const k of price) if (new Date(k.t).getTime() <= tt) best = k; return best; };
    return { x, y, path, fill, at };
  }, [price]);
  if (price.length < 2) return <p className="py-6 text-center text-sm text-fg-3">No price history yet.</p>;
  const shown = moments.slice(0, 5);
  const colOf = (e: Moment) => (e.kind === "signal" ? "var(--accent)" : e.kind === "skilled" ? (e.side === "NO" ? "var(--no)" : "var(--yes)") : "var(--heat-2)");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Price over time with key moments">
        <defs><linearGradient id="mfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--fg-2)" stopOpacity="0.16" /><stop offset="1" stopColor="var(--fg-2)" stopOpacity="0" /></linearGradient></defs>
        {m.y.ticks(3).map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={m.y(v)} y2={m.y(v)} stroke="var(--line)" strokeDasharray="2 5" /><text x={P.l - 6} y={m.y(v) + 3} textAnchor="end" className="fill-fg-3 text-[10px]">{Math.round(v * 100)}¢</text></g>)}
        <path d={m.fill} fill="url(#mfill)" />
        <path d={m.path} fill="none" stroke="var(--fg-2)" strokeWidth={1.5} />
        {m.x.ticks(6).map((d) => <text key={d.getTime()} x={m.x(d)} y={H - 6} textAnchor="middle" className="fill-fg-3 text-[10px]">{d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</text>)}
        {shown.map((e, i) => {
          const k = m.at(e.t); if (!k) return null;
          const cx = m.x(new Date(e.t)), cy = m.y(k.p);
          return (
            <g key={i}>
              <circle cx={cx} cy={cy} r={9} fill="var(--surface)" stroke={colOf(e)} strokeWidth={1.6} />
              <text x={cx} y={cy + 3.5} textAnchor="middle" className="num text-[10px] font-semibold" fill={colOf(e)}>{i + 1}</text>
            </g>
          );
        })}
      </svg>
      {shown.length > 0 && (
        <ol className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {shown.map((e, i) => (
            <li key={i} className="flex items-start gap-2.5 text-[12.5px] leading-snug">
              <span className="num mt-px grid size-5 shrink-0 place-items-center rounded-full border text-[10px] font-semibold" style={{ borderColor: colOf(e), color: colOf(e) }}>{i + 1}</span>
              <span className="text-fg-2"><span className="text-fg-3">{new Date(e.t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} · </span>{e.label}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** How much of each side the top 10 holders own. */
export function Concentration({ rows }: { rows: Array<{ side: "YES" | "NO"; top10: number; total: number; holders: number }> }) {
  return (
    <div className="space-y-4">
      {rows.map((r) => {
        const share = r.total > 0 ? r.top10 / r.total : 0;
        return (
          <div key={r.side}>
            <div className="flex items-baseline justify-between text-xs">
              <span className={r.side === "YES" ? "font-semibold text-yes" : "font-semibold text-no"}>{r.side}</span>
              <span className="text-fg-3"><span className="num text-fg">{Math.round(share * 100)}%</span> held by the top 10 · {usd(r.total)} total</span>
            </div>
            <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: r.side === "YES" ? "var(--yes)" : "var(--no)", opacity: 0.8 }} />
            </div>
          </div>
        );
      })}
      <p className="text-[11px] leading-relaxed text-fg-3">{rows.some((r) => r.total > 0 && r.top10 / r.total >= 0.5) ? "A few wallets dominate at least one side: their moves can swing this market." : "Money is spread across many wallets: no single whale controls a side."}</p>
    </div>
  );
}

/** Cumulative realized PnL, day by day (green above zero, rose below). Hover for the figure. */
export function PnlCurve({ points, height = 230 }: { points: Array<{ d: string; pnl: number }>; height?: number }) {
  const ref = useRef<SVGSVGElement>(null); const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = height, P = { l: 52, r: 12, t: 12, b: 24 };
  const m = useMemo(() => {
    const ts = points.map((p) => new Date(`${p.d}T00:00:00Z`).getTime());
    const x = scaleTime().domain([ts[0] ?? Date.now() - 86400_000, ts[ts.length - 1] ?? Date.now()]).range([P.l, W - P.r]);
    const vs = points.map((p) => p.pnl); const lo = Math.min(0, ...vs), hi = Math.max(0, ...vs); const pad = (hi - lo) * 0.08 || 1;
    const y = scaleLinear().domain([lo - pad, hi + pad]).range([H - P.b, P.t]);
    const xs = (p: { d: string }) => x(new Date(`${p.d}T00:00:00Z`));
    const path = line<{ d: string; pnl: number }>().x(xs).y((p) => y(p.pnl)).curve(curveMonotoneX)(points) ?? "";
    const fill = area<{ d: string; pnl: number }>().x(xs).y0(y(0)).y1((p) => y(p.pnl)).curve(curveMonotoneX)(points) ?? "";
    return { x, y, xs, path, fill };
  }, [points, H]);
  if (points.length < 2) return <p className="py-10 text-center text-sm text-fg-3">Not enough finished positions to draw a curve yet.</p>;
  const last = points[points.length - 1]!.pnl; const up = last >= 0; const hp = hover != null ? points[hover] : null;
  const col = up ? "var(--good)" : "var(--crit)";
  return (
    <div className="relative">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Cumulative realized profit and loss over time"
        onMouseMove={(e) => { const b = ref.current!.getBoundingClientRect(); const px = ((e.clientX - b.left) / b.width) * W; let bi = 0, bd = Infinity; points.forEach((p, i) => { const d = Math.abs(m.xs(p) - px); if (d < bd) { bd = d; bi = i; } }); setHover(bi); }}
        onMouseLeave={() => setHover(null)}>
        <defs><linearGradient id="pnlfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={col} stopOpacity="0.22" /><stop offset="1" stopColor={col} stopOpacity="0" /></linearGradient></defs>
        {m.y.ticks(4).map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={m.y(v)} y2={m.y(v)} stroke="var(--line)" strokeDasharray={v === 0 ? "0" : "2 5"} /><text x={P.l - 6} y={m.y(v) + 3} textAnchor="end" className="fill-fg-3 text-[10px]">{usd(v)}</text></g>)}
        {m.x.ticks(5).map((d, i, all) => <text key={d.getTime()} x={m.x(d)} y={H - 6} textAnchor={i === all.length - 1 && m.x(d) > W - 40 ? "end" : "middle"} className="fill-fg-3 text-[10px]">{(m.x.domain()[1]!.getTime() - m.x.domain()[0]!.getTime()) < 150 * 86400_000 ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : `${d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })} ’${String(d.getUTCFullYear()).slice(2)}`}</text>)}
        <path d={m.fill} fill="url(#pnlfill)" />
        <path d={m.path} fill="none" stroke={col} strokeWidth={2} />
        {hp && <g><line x1={m.xs(hp)} x2={m.xs(hp)} y1={P.t} y2={H - P.b} stroke="var(--line-2)" /><circle cx={m.xs(hp)} cy={m.y(hp.pnl)} r={4} fill={col} stroke="var(--surface)" strokeWidth={2} /></g>}
      </svg>
      {hp && (
        <div className="pointer-events-none absolute top-1 rounded-lg border border-white/10 bg-[#0c1219] px-2.5 py-1.5 text-[11px] shadow-xl" style={{ left: `calc(${(m.xs(hp) / W) * 100}% + ${m.xs(hp) / W > 0.7 ? -150 : 10}px)` }}>
          <div className="text-fg-3">{fmtDay(hp.d)}</div><div className={`num font-semibold ${hp.pnl >= 0 ? "text-good" : "text-crit"}`}>{hp.pnl >= 0 ? "+" : "−"}{usd(Math.abs(hp.pnl))}</div>
        </div>
      )}
    </div>
  );
}

/** Where it wins: win rate by entry price, against the win rate the price implied (the dashed diagonal). */
export function Calibration({ buckets, height = 230 }: { buckets: Array<{ lo: number; hi: number; n: number; win_rate: number | null; avg_entry: number | null }>; height?: number }) {
  const W = 640, H = height, P = { l: 36, r: 12, t: 12, b: 30 };
  const x = (v: number) => P.l + v * (W - P.l - P.r); const y = (v: number) => H - P.b - v * (H - P.t - P.b);
  const bw = (W - P.l - P.r) / 10 - 6;
  const used = buckets.filter((b) => b.n > 0);
  if (!used.length) return <p className="py-10 text-center text-sm text-fg-3">No resolved positions yet.</p>;
  const beat = used.filter((b) => (b.win_rate ?? 0) > (b.avg_entry ?? (b.lo + b.hi) / 2)).length;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Win rate by entry price compared with the price paid">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray="2 5" /><text x={P.l - 6} y={y(v) + 3} textAnchor="end" className="fill-fg-3 text-[10px]">{v * 100}%</text></g>)}
        {buckets.map((b, i) => {
          const cx = x((b.lo + b.hi) / 2); const wr = b.win_rate; const imp = b.avg_entry ?? (b.lo + b.hi) / 2; const good = wr != null && wr > imp;
          return (
            <g key={i}>
              {wr != null && <rect x={cx - bw / 2} y={y(wr)} width={bw} height={Math.max(1, y(0) - y(wr))} rx={3} fill={good ? "var(--good)" : "var(--crit)"} fillOpacity={0.55} />}
              <text x={cx} y={H - 16} textAnchor="middle" className="fill-fg-3 text-[10px]">{Math.round(b.lo * 100)}–{Math.round(b.hi * 100)}¢</text>
              {b.n > 0 && <text x={cx} y={H - 4} textAnchor="middle" className="fill-fg-3/70 text-[9px]">n={b.n}</text>}
            </g>
          );
        })}
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="var(--fg-2)" strokeDasharray="4 4" strokeOpacity={0.6} />
      </svg>
      <p className="mt-1 text-[12px] text-fg-3">Bars are how often positions bought at that price won; the dashed line is what the price implied. It beats the price in <span className="text-fg">{beat} of {used.length}</span> price ranges.</p>
    </div>
  );
}
