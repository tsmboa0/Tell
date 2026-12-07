// Smaller visuals: score breakdown, Tug of War, Receipts Wall, holder map, hourly bars, sparkline.
import * as d3 from "d3";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { Holder, Pulse, Reason, Signal } from "../lib/api";
import { cents, marketTitle, short, usd } from "../lib/format";
import { type Tip, Tooltip, useSize } from "./common";

const REASON_MAX: Record<string, number> = { size: 25, fresh: 20, character: 20, funding: 25, knowable: 15, news: 15, timing: 10 };

/** Score breakdown: one bar per component, filled to its points out of its maximum. */
export function ScoreBars({ reasons }: { reasons: Reason[] }) {
  return (
    <ul className="space-y-2.5">
      {reasons.map((r) => {
        const max = REASON_MAX[r.key] ?? 25; const off = r.key === "news" && r.points === 0 && /pending|not checked/.test(r.value);
        return (
          <li key={r.key}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className={off ? "text-fg-3" : "text-fg"}>{r.label}</span>
              <span className="num shrink-0 text-fg-2"><span className={r.points > 0 ? "text-fg" : ""}>{r.points}</span> / {max}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <div className="h-full rounded-full" style={{ width: `${(Math.min(max, r.points) / max) * 100}%`, background: r.points >= max * 0.7 ? "var(--heat-3)" : "var(--heat-2)" }} />
            </div>
            <div className="mt-0.5 text-xs text-fg-3">{r.value}</div>
          </li>
        );
      })}
    </ul>
  );
}

/** Tug of War (PLAN.md §22.10): crowd price vs skilled-wallet lean on a 0–100¢ track. */
export function TugOfWar({ rows }: { rows: Pulse["divergence"] }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => {
        const a = Math.min(r.crowd_yes, r.lean_yes), b = Math.max(r.crowd_yes, r.lean_yes);
        return (
          <li key={r.market_id} className="px-4 py-3">
            <Link to={`/m/${encodeURIComponent(r.market_id)}`} className="line-clamp-1 text-[13px] text-fg hover:text-accent">{marketTitle(r.question, r.market_id)}</Link>
            <div className="relative mt-2 h-4" role="img" aria-label={`Market ${cents(r.crowd_yes)}, smart money ${cents(r.lean_yes)}`}>
              <div className="absolute inset-x-0 top-1/2 h-px bg-line-2" />
              <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-accent/40" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />
              <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ctx" style={{ left: `${r.crowd_yes * 100}%` }} />
              <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent" style={{ left: `${r.lean_yes * 100}%` }} />
            </div>
            <div className="num mt-1 flex justify-between text-[11px] text-fg-3">
              <span>Market <span className="text-fg-2">{cents(r.crowd_yes)}</span></span>
              <span>{r.n_skilled} skilled · Smart money <span className="text-accent">{cents(r.lean_yes)}</span></span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Receipts Wall (PLAN.md §22.9): every graded signal as a square, in time order. */
export function ReceiptsWall({ signals }: { signals: Signal[] }) {
  const graded = [...signals].sort((a, b) => +new Date(a.fired_at) - +new Date(b.fired_at));
  return (
    <div className="flex flex-wrap gap-1" role="list" aria-label="Signal receipts">
      {graded.map((s) => (
        <Link key={s.id} to={`/signals/${s.id}`} role="listitem" title={`${s.grade ? (s.grade.won ? "Right" : "Wrong") : "Pending"} · ${s.sentence}`}
          className="size-3.5 rounded-[3px] hover:ring-2 hover:ring-fg"
          style={{ background: !s.grade ? "var(--surface-3)" : s.grade.won ? `color-mix(in oklab, var(--good) ${50 + s.score / 2}%, transparent)` : `color-mix(in oklab, var(--crit) ${50 + s.score / 2}%, transparent)` }} />
      ))}
    </div>
  );
}

/** Holder map (PLAN.md §22.14): circles sized by position value, YES on the left, NO on the right; teal ring = top-10% skill. */
export function HolderPack({ holders, price, height = 320 }: { holders: Holder[]; price: number; height?: number }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const nav = useNavigate();
  const packs = useMemo(() => {
    if (width < 100) return [];
    const sides = (["YES", "NO"] as const).map((side) => {
      const hs = holders.filter((h) => h.outcome_side === side).map((h) => ({ ...h, value: h.net_qty * (side === "YES" ? price : 1 - price) }));
      return { side, hs, total: d3.sum(hs, (h) => h.value) };
    });
    const maxTotal = Math.max(1e-9, ...sides.map((x) => x.total));
    const w = width / 2; const box = Math.min(w - 16, height - 40);
    // one scale for both sides: each pack's diameter follows the square root of its total, so area compares honestly
    return sides.map(({ side, hs, total }, i) => {
      const d = Math.max(8, box * Math.sqrt(total / maxTotal));
      const root = d3.pack<unknown>().size([d, d]).padding(1.5)(d3.hierarchy({ children: hs } as never).sum((x) => (x as { value?: number }).value ?? 0) as never);
      const top5 = d3.sum([...hs].sort((a, b) => b.value - a.value).slice(0, 5), (h) => h.value);
      return { side, x: i * w + 8, ox: (w - 16 - d) / 2, oy: (height - 40 - d) / 2, total, top5: total ? top5 / total : 0,
        leaves: root.leaves() as unknown as Array<d3.HierarchyCircularNode<Holder & { value: number }>>, n: hs.length };
    });
  }, [holders, price, width, height]);
  return (
    <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={() => setTip(null)}>
      <svg width={width} height={height} role="img" aria-label="Holders by position value, YES and NO">
        {packs.map((p) => (
          <g key={p.side} transform={`translate(${p.x},0)`}>
            <text x={0} y={14} className={`text-[12px] font-semibold ${p.side === "YES" ? "fill-yes" : "fill-no"}`}>{p.side} · {usd(p.total)}</text>
            <text x={0} y={28} className="fill-fg-3 text-[11px]">{p.n ? `top 5 hold ${Math.round(p.top5 * 100)}%` : "no holders"}</text>
            <g transform={`translate(${p.ox},${36 + p.oy})`}>
              {p.leaves.map((l) => {
                const h = l.data; const top = (h.skill_pct ?? 0) >= 0.9;
                return (
                  <circle key={h.wallet} cx={l.x} cy={l.y} r={Math.max(1, l.r)} className="cursor-pointer"
                    fill={p.side === "YES" ? "var(--yes)" : "var(--no)"} fillOpacity={0.3 + Math.min(0.5, (h.skill_pct ?? 0) * 0.5)}
                    stroke={top ? "var(--accent)" : "transparent"} strokeWidth={2}
                    onClick={() => nav(`/w/${h.wallet}`)}
                    onMouseMove={(e) => {
                      const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                      setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content: (
                        <div className="num"><div className="font-sans font-medium">{short(h.wallet)}</div>
                          <div>{Math.round(h.net_qty).toLocaleString()} {p.side} shares · {usd(h.value)}</div>
                          <div className="text-fg-2">avg entry {cents(h.avg_entry)}{h.skill_pct != null ? ` · top ${Math.max(1, Math.round((1 - h.skill_pct) * 100))}% skill` : ""}</div></div>) });
                    }} />
                );
              })}
            </g>
          </g>
        ))}
      </svg>
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

/** Thin bar strip (hourly volume) with an accessible summary. */
export function Bars({ values, color = "var(--fg-3)", height = 28, label }: { values: number[]; color?: string; height?: number; label: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex items-end gap-px" style={{ height }} role="img" aria-label={label}>
      {values.map((v, i) => <div key={i} className="flex-1 rounded-[1px]" style={{ height: `${Math.max(2, (v / max) * 100)}%`, background: color, opacity: i === values.length - 1 ? 1 : 0.55 }} />)}
    </div>
  );
}
