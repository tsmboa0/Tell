// Market Heat (PLAN.md §22.11): rectangles sized by 24h volume, grouped by category.
// Colour switch: price move (blue up / red down) or "big-trade share" (amber: how much volume came in outsized trades).
import * as d3 from "d3";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import type { Pulse } from "../lib/api";
import { CATEGORY_LABEL, cents, marketTitle, move, pct, usd } from "../lib/format";
import { type Tip, Tooltip, useSize } from "./common";

type Item = Pulse["heat"][number];
export type HeatMode = "move" | "big";

export function Treemap({ items, mode, height = 360 }: { items: Item[]; mode: HeatMode; height?: number }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const nav = useNavigate();
  const root = useMemo(() => {
    if (width < 100 || !items.length) return null;
    const groups = d3.group(items, (d) => d.category || "other");
    const h = d3.hierarchy<{ children?: unknown[] } | Item>({ children: [...groups].map(([k, v]) => ({ name: k, children: v })) } as never)
      .sum((d) => ((d as Item).volume ?? 0)).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    return d3.treemap<unknown>().tile(d3.treemapSquarify.ratio(1.3)).size([width, height]).paddingOuter(2).paddingTop(18).paddingInner(2).round(true)(h as never);
  }, [items, width, height]);

  // colour-mix keeps the scale on theme tokens in both light and dark
  const fill = (d: Item) => {
    if (mode === "big") return `color-mix(in oklab, var(--heat-2) ${Math.round(8 + Math.min(1, d.big_share * 1.6) * 62)}%, var(--surface-2))`;
    const c = Math.max(-1, Math.min(1, d.change / 0.25));
    return c >= 0 ? `color-mix(in oklab, var(--yes) ${Math.round(12 + c * 60)}%, var(--surface-2))` : `color-mix(in oklab, var(--no) ${Math.round(12 - c * 60)}%, var(--surface-2))`;
  };

  return (
    <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={() => setTip(null)}>
      {root && (
        <svg width={width} height={height} role="img" aria-label="Treemap of the top markets by 24-hour volume, grouped by category">
          {root.children?.map((g) => (
            <g key={(g.data as { name: string }).name}>
              <text x={g.x0 + 4} y={g.y0 + 13} className="fill-fg-3 text-[11px] font-medium uppercase tracking-wide">
                {CATEGORY_LABEL[(g.data as { name: string }).name] ?? (g.data as { name: string }).name} · {usd(g.value ?? 0)}
              </text>
              {g.children?.map((n) => {
                const d = n.data as Item; const w = n.x1 - n.x0, h = n.y1 - n.y0;
                return (
                  <g key={d.market_id} transform={`translate(${n.x0},${n.y0})`} className="cursor-pointer"
                    onClick={() => nav(`/m/${encodeURIComponent(d.market_id)}`)}
                    onMouseMove={(e) => {
                      const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                      setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content: (
                        <div>
                          <div className="font-medium">{marketTitle(d.question, d.market_id)}</div>
                          <div className="num mt-1 grid grid-cols-2 gap-x-3 text-fg-2">
                            <span>24h volume</span><span className="text-right text-fg">{usd(d.volume)}</span>
                            <span>YES price</span><span className="text-right text-fg">{cents(d.p_now)} ({move(d.change)})</span>
                            <span>In big trades</span><span className="text-right text-fg">{pct(d.big_share)}</span>
                          </div>
                        </div>) });
                    }}>
                    <rect width={w} height={h} rx={3} fill={fill(d)} className="stroke-transparent hover:stroke-fg" strokeWidth={1} />
                    {w > 84 && h > 34 && (
                      <foreignObject width={w} height={h} className="pointer-events-none">
                        <div className="flex h-full flex-col justify-between overflow-hidden p-1.5 text-[11px] leading-tight">
                          <span className={`${h > 70 ? "line-clamp-2" : "line-clamp-1"} text-fg`}>{marketTitle(d.question, d.market_id)}</span>
                          {h > 58 && <span className="num truncate text-fg-2">{usd(d.volume)} · {mode === "big" ? pct(d.big_share) : move(d.change)}</span>}
                        </div>
                      </foreignObject>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}
