// Trade-Bubble Price Chart (PLAN.md §22.4): what happened in this market, and who moved it.
// Line = YES price. Bubbles = individual trades (area ∝ USD; blue = bought YES or sold NO, red = the opposite;
// a teal ring = top-10% skill wallet). Teal markers = signals. Below: YES vs NO money per bucket.
import * as d3 from "d3";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import type { Candle, Signal, Trade } from "../lib/api";
import { cents, short, usd, utc } from "../lib/format";
import { type Tip, Tooltip, useSize } from "./common";

export function PriceChart({ candles, trades = [], signals = [], height = 380, mark }: {
  candles: Candle[]; trades?: Trade[]; signals?: Signal[]; height?: number; mark?: { t: string; label: string };
}) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const nav = useNavigate();
  const M = { l: 44, r: 12, t: 12, b: 22 };
  const flowH = Math.round(height * 0.2);
  const priceH = height - flowH - 10;

  const s = useMemo(() => {
    if (width < 100 || !candles.length) return null;
    const times = [...candles.map((c) => +new Date(c.ts)), ...trades.map((t) => +new Date(t.t))];
    let [t0, t1] = d3.extent(times) as [number, number];
    if (t0 === t1) { t0 -= 3600_000; t1 += 3600_000; }
    const x = d3.scaleUtc().domain([t0, t1]).range([M.l, width - M.r]);
    const lo = d3.min(candles, (c) => c.low) ?? 0, hi = d3.max(candles, (c) => c.high) ?? 1;
    const pad = Math.max(0.03, (hi - lo) * 0.12);
    const y = d3.scaleLinear().domain([Math.max(0, lo - pad), Math.min(1, hi + pad)]).range([priceH - M.b + M.t, M.t]).nice();
    const maxUsd = d3.max(trades, (t) => t.usd) ?? 1;
    const r = d3.scaleSqrt().domain([0, maxUsd]).range([0, Math.min(18, width / 40)]);
    const maxFlow = d3.max(candles, (c) => Math.max(c.yes_flow, c.no_flow)) || 1;
    const fy = d3.scaleLinear().domain([0, maxFlow]).range([0, flowH / 2 - 2]);
    const line = d3.line<Candle>().x((c) => x(+new Date(c.ts))).y((c) => y(c.close)).curve(d3.curveStepAfter);
    const bw = Math.max(1, Math.min(12, ((width - M.l - M.r) / Math.max(1, candles.length)) * 0.8));
    return { x, y, r, fy, line, bw };
  }, [candles, trades, width, height]);

  const nearest = useMemo(() => {
    if (cursor == null || !s) return null;
    const t = +s.x.invert(cursor);
    const i = d3.bisector((c: Candle) => +new Date(c.ts)).center(candles, t);
    return candles[i] ?? null;
  }, [cursor, s, candles]);

  const flowTop = priceH + 10;
  const yesFlow = (t: Trade) => (t.side === "BUY") === (t.outcome_side === "YES");

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }} onMouseLeave={() => { setTip(null); setCursor(null); }}>
      {s && (
        <svg width={width} height={height} role="img" aria-label="YES price over time with individual trades as bubbles"
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCursor(e.clientX - r.left); }}>
          {/* grid + axes */}
          {s.y.ticks(5).map((v) => (
            <g key={v}><line x1={M.l} x2={width - M.r} y1={s.y(v)} y2={s.y(v)} stroke="var(--line)" strokeDasharray="2 4" />
              <text x={M.l - 6} y={s.y(v)} textAnchor="end" dominantBaseline="middle" className="num fill-fg-3 text-[10px]">{cents(v)}</text></g>
          ))}
          {s.x.ticks(Math.max(2, Math.floor(width / 140))).map((v) => (
            <text key={+v} x={s.x(v)} y={priceH - M.b + M.t + 16} textAnchor="middle" className="num fill-fg-3 text-[10px]">{fmtTick(v, s.x.domain())}</text>
          ))}
          {/* signal markers */}
          {signals.map((sg) => {
            const xx = s.x(+new Date(sg.fired_at)); if (xx < M.l || xx > width - M.r) return null;
            return (
              <g key={sg.id} className="cursor-pointer" onClick={() => nav(`/signals/${sg.id}`)}>
                <line x1={xx} x2={xx} y1={M.t} y2={priceH - M.b + M.t} stroke="var(--accent)" strokeOpacity={0.6} strokeDasharray="3 3" />
                <circle cx={xx} cy={M.t + 4} r={5} fill="var(--accent)"><title>{sg.sentence}</title></circle>
              </g>
            );
          })}
          {mark && (() => { const xx = s.x(+new Date(mark.t)); return (
            <g><line x1={xx} x2={xx} y1={M.t} y2={priceH - M.b + M.t} stroke="var(--accent)" strokeWidth={1.5} />
              <text x={xx + 4} y={M.t + 10} className="fill-accent text-[11px] font-medium">{mark.label}</text></g>); })()}
          {/* price */}
          <path d={s.line(candles) ?? ""} fill="none" stroke="var(--fg-2)" strokeWidth={1.5} />
          {/* trade bubbles */}
          <g>
            {trades.map((t) => {
              const top = (t.skill_pct ?? 0) >= 0.9;
              return (
                <circle key={t.id} cx={s.x(+new Date(t.t))} cy={s.y(t.implied_yes)} r={Math.max(1.5, s.r(t.usd))}
                  fill={yesFlow(t) ? "var(--yes)" : "var(--no)"} fillOpacity={0.28}
                  stroke={top ? "var(--accent)" : yesFlow(t) ? "var(--yes)" : "var(--no)"} strokeWidth={top ? 2 : 0.8} strokeOpacity={top ? 1 : 0.7}
                  className="cursor-pointer"
                  onClick={() => nav(`/w/${t.wallet}`)}
                  onMouseMove={(e) => {
                    e.stopPropagation();
                    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content: (
                      <div className="num">
                        <div className="font-sans font-medium">{t.side === "BUY" ? "Bought" : "Sold"} {usd(t.usd)} of {t.outcome || t.outcome_side} at {cents(t.price)}</div>
                        <div className="text-fg-2">{short(t.wallet)}{t.skill_pct != null ? ` · top ${Math.max(1, Math.round((1 - t.skill_pct) * 100))}% skill` : ""}</div>
                        <div className="text-fg-3">{utc(t.t)}</div>
                      </div>) });
                  }} />
              );
            })}
          </g>
          {/* flow: YES money up, NO money down */}
          <line x1={M.l} x2={width - M.r} y1={flowTop + flowH / 2} y2={flowTop + flowH / 2} stroke="var(--line)" />
          <text x={M.l - 6} y={flowTop + 6} textAnchor="end" className="fill-yes text-[10px]">YES $</text>
          <text x={M.l - 6} y={flowTop + flowH - 2} textAnchor="end" className="fill-no text-[10px]">NO $</text>
          {candles.map((c) => {
            const xx = s.x(+new Date(c.ts)) - s.bw / 2;
            return (
              <g key={c.ts}>
                <rect x={xx} width={s.bw} y={flowTop + flowH / 2 - s.fy(c.yes_flow)} height={s.fy(c.yes_flow)} fill="var(--yes)" fillOpacity={0.6} />
                <rect x={xx} width={s.bw} y={flowTop + flowH / 2} height={s.fy(c.no_flow)} fill="var(--no)" fillOpacity={0.6} />
              </g>
            );
          })}
          {/* crosshair */}
          {nearest && cursor != null && cursor > M.l && (
            <g pointerEvents="none">
              <line x1={s.x(+new Date(nearest.ts))} x2={s.x(+new Date(nearest.ts))} y1={M.t} y2={flowTop + flowH} stroke="var(--fg-3)" strokeOpacity={0.5} />
              <circle cx={s.x(+new Date(nearest.ts))} cy={s.y(nearest.close)} r={3.5} fill="var(--fg)" />
            </g>
          )}
        </svg>
      )}
      {nearest && !tip && (
        <div className="num pointer-events-none absolute right-3 top-2 rounded-md bg-surface/90 px-2 py-1 text-[11px] text-fg-2">
          {utc(nearest.ts)} · <span className="text-fg">{cents(nearest.close)}</span> · {usd(nearest.volume)} · <span className="text-yes">{usd(nearest.yes_flow)}</span>/<span className="text-no">{usd(nearest.no_flow)}</span>
        </div>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

function fmtTick(v: Date, dom: Date[] | number[]) {
  const span = +dom[1]! - +dom[0]!;
  const iso = v.toISOString();
  if (span < 2 * 86400_000) return iso.slice(11, 16);
  if (span < 90 * 86400_000) return `${iso.slice(5, 10)} ${iso.slice(11, 13)}h`.replace(" 00h", "");
  return iso.slice(0, 10);
}

/** Small price path with a single marker (signal detail). */
export function PricePath({ points, at, height = 200 }: { points: Array<{ ts: string; p: number; volume: number }>; at: string; height?: number }) {
  const candles: Candle[] = points.map((p) => ({ ts: p.ts, open: p.p, high: p.p, low: p.p, close: p.p, volume: p.volume, trades: 0, yes_flow: 0, no_flow: 0 }));
  return <PriceChart candles={candles} height={height} mark={{ t: at, label: "signal" }} />;
}
