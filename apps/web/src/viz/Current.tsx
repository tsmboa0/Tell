// The Current (PLAN.md §22.1): where money is flowing right now, and from whom.
// Left: wallet tiers. Right: the markets taking the most money. Stream width = USD bought in the window (square-root
// scale, so small sharp flows stay visible next to the crowd). Particles = live flow over the last 5 minutes, blue for
// YES and red for NO. A market with a signal in the window turns teal.
import { sankey, type SankeyLink, type SankeyNode } from "d3-sankey";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { Flows, Side, Tier } from "../lib/api";
import { marketTitle, usd } from "../lib/format";
import { cssVar, type Tip, Tooltip, useReducedMotion, useSize } from "./common";

export const TIER_LABEL: Record<Tier, string> = { top: "Top-skill wallets", skilled: "Skilled wallets", fresh: "Fresh wallets", crowd: "The crowd" };
const TIER_HINT: Record<Tier, string> = {
  top: "Top 10% by event-market skill",
  skilled: "Top 25% by skill",
  fresh: "First trade under 48h ago",
  crowd: "Everyone else",
};

interface N { id: string; kind: "tier" | "market"; label: string; usd: number; flagged?: boolean; extra?: string }
interface L { source: string; target: string; value: number; usd: number; usd_recent: number; side: Side; wallets: number; tier: Tier; market: string }
type SN = SankeyNode<N, L>; type SL = SankeyLink<N, L>;

export function Current({ data, height = 420 }: { data: Flows; height?: number }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const nav = useNavigate();
  const [tip, setTip] = useState<Tip | null>(null);
  const [hover, setHover] = useState<string | null>(null);   // node id or link key

  const graph = useMemo(() => {
    if (width < 200) return null;
    const tiers = data.tiers.filter((t) => t.usd > 0);
    const nodes: N[] = [
      ...tiers.map((t) => ({ id: `t:${t.id}`, kind: "tier" as const, label: TIER_LABEL[t.id], usd: t.usd, extra: `${t.wallets} wallets` })),
      ...data.markets.map((m) => ({ id: `m:${m.id}`, kind: "market" as const, label: m.id === "other" ? m.question : marketTitle(m.question, m.id), usd: m.usd, flagged: m.flagged })),
    ];
    const ids = new Set(nodes.map((n) => n.id));
    const links: L[] = data.links.filter((l) => l.usd > 0 && ids.has(`t:${l.tier}`) && ids.has(`m:${l.market}`))
      .map((l) => ({ source: `t:${l.tier}`, target: `m:${l.market}`, value: Math.sqrt(l.usd), usd: l.usd, usd_recent: l.usd_recent, side: l.side, wallets: l.wallets, tier: l.tier, market: l.market }));
    if (!links.length) return null;
    const labelW = Math.min(300, Math.max(150, width * 0.3));
    const s = sankey<N, L>().nodeId((d) => d.id).nodeWidth(8).nodePadding(10).nodeSort(null)
      .extent([[150, 8], [width - labelW, height - 8]]);
    const g = s({ nodes: nodes.map((n) => ({ ...n })), links: links.map((l) => ({ ...l })) });
    // tier labels: keep them 30px apart (tiny tiers stack up next to the crowd), clamped to the chart
    const tiersN = (g.nodes as SN[]).filter((n) => n.kind === "tier").sort((a, b) => a.y0! - b.y0!);
    const ys = tiersN.map((n) => (n.y0! + n.y1!) / 2);
    for (let it = 0; it < 30; it++) for (let i = 1; i < ys.length; i++) if (ys[i]! - ys[i - 1]! < 30) { const d = (30 - (ys[i]! - ys[i - 1]!)) / 2; ys[i - 1]! -= d; ys[i]! += d; }
    const shift = Math.max(0, 18 - ys[0]!) - Math.max(0, ys[ys.length - 1]! - (height - 18));
    tiersN.forEach((n, i) => { (n as SN & { labelY: number }).labelY = ys[i]! + shift; });
    return g;
  }, [data, width, height]);

  // particles: canvas overlay, rate follows last-5-minute flow (with a floor so every stream shows life)
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !graph || reduced) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = width * dpr; cv.height = height * dpr;
    const ctx = cv.getContext("2d")!; ctx.scale(dpr, dpr);
    const colors = { YES: cssVar("--yes"), NO: cssVar("--no") };
    const links = graph.links as SL[];
    const maxRecent = Math.max(1, ...links.map((l) => l.usd_recent));
    const maxUsd = Math.max(1, ...links.map((l) => l.usd));
    type P = { l: SL; t: number; off: number; speed: number };
    const parts: P[] = [];
    let raf = 0; let last = performance.now();
    const point = (l: SL, t: number, off: number) => {
      const s = l.source as SN, g = l.target as SN;
      const x0 = s.x1!, x1 = g.x0!, y0 = l.y0! + off, y1 = l.y1! + off, mx = (x0 + x1) / 2;
      const u = 1 - t;
      return [u * u * u * x0 + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * x1, u * u * u * y0 + 3 * u * u * t * y0 + 3 * u * t * t * y1 + t * t * t * y1] as const;
    };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      for (const l of links) {
        const rate = 0.25 + 5 * (l.usd_recent / maxRecent) + 1.2 * Math.sqrt(l.usd / maxUsd);   // particles per second
        if (Math.random() < rate * dt && parts.length < 1500) parts.push({ l, t: 0, off: (Math.random() - 0.5) * Math.max(1, l.width! - 2), speed: 0.18 + Math.random() * 0.12 });
      }
      ctx.clearRect(0, 0, width, height);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]!; p.t += p.speed * dt;
        if (p.t >= 1) { parts.splice(i, 1); continue; }
        const [x, y] = point(p.l, p.t, p.off);
        ctx.globalAlpha = Math.min(1, p.t * 6, (1 - p.t) * 6) * 0.9;
        ctx.fillStyle = colors[p.l.side];
        ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [graph, width, height, reduced]);

  const path = (l: SL) => {
    const s = l.source as SN, g = l.target as SN; const x0 = s.x1!, x1 = g.x0!, mx = (x0 + x1) / 2;
    return `M${x0},${l.y0}C${mx},${l.y0} ${mx},${l.y1} ${x1},${l.y1}`;
  };
  const linkKey = (l: SL) => `${l.tier}|${l.market}|${l.side}`;
  const lit = (l: SL) => !hover || hover === linkKey(l) || hover === (l.source as SN).id || hover === (l.target as SN).id;

  const takeaway = useMemo(() => {
    const smart = data.tiers.filter((t) => t.id === "top" || t.id === "skilled").reduce((a, t) => a + t.usd, 0);
    const fresh = data.tiers.find((t) => t.id === "fresh")?.usd ?? 0;
    const total = data.tiers.reduce((a, t) => a + t.usd, 0);
    return { smart, fresh, total };
  }, [data]);

  return (
    <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={() => { setTip(null); setHover(null); }}>
      <p className="sr-only">
        In the last {data.hours} hour{data.hours > 1 ? "s" : ""}, {usd(takeaway.total)} was bought across the markets shown; skilled wallets put in {usd(takeaway.smart)} and fresh wallets {usd(takeaway.fresh)}.
      </p>
      {graph && (
        <>
          <svg width={width} height={height} className="absolute inset-0" role="img" aria-label="Money flow from wallet tiers to markets">
            <g fill="none">
              {(graph.links as SL[]).map((l, i) => {
                const flagged = (l.target as SN).flagged;
                return (
                  <path key={i} d={path(l)} strokeWidth={Math.max(1, l.width!)}
                    stroke={flagged ? "var(--accent)" : l.side === "YES" ? "var(--yes)" : "var(--no)"}
                    strokeOpacity={lit(l) ? (flagged ? 0.35 : 0.14) : 0.04}
                    className="cursor-pointer transition-[stroke-opacity] duration-150"
                    onMouseMove={(e) => {
                      const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                      setHover(linkKey(l));
                      setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content: (
                        <div>
                          <div className="font-medium">{TIER_LABEL[l.tier]} → {l.side === "YES" ? "YES" : "NO"}</div>
                          <div className="mt-0.5 text-fg-2">{(l.target as SN).label}</div>
                          <div className="num mt-1">{usd(l.usd)} in {data.hours}h · {l.wallets} wallet{l.wallets === 1 ? "" : "s"}</div>
                          {l.usd_recent > 0 && <div className="num text-fg-3">{usd(l.usd_recent)} in the last 5 min</div>}
                        </div>) });
                    }}
                    onClick={() => l.market !== "other" && nav(`/m/${encodeURIComponent(l.market)}`)} />
                );
              })}
            </g>
            {(graph.nodes as SN[]).map((n) => {
              const h = Math.max(2, n.y1! - n.y0!); const isTier = n.kind === "tier"; const isOther = n.id === "m:other";
              return (
                <g key={n.id} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}
                  className={!isTier && !isOther ? "cursor-pointer" : undefined}
                  onClick={() => !isTier && !isOther && nav(`/m/${encodeURIComponent(n.id.slice(2))}`)}>
                  <rect x={n.x0} y={n.y0} width={n.x1! - n.x0!} height={h} rx={2}
                    fill={n.flagged ? "var(--accent)" : isTier ? "var(--fg-2)" : "var(--line-2)"} className={n.flagged ? "pulse-once" : undefined} />
                  {isTier ? (() => {
                    const ly = (n as SN & { labelY?: number }).labelY ?? (n.y0! + n.y1!) / 2; const cy = (n.y0! + n.y1!) / 2;
                    return (<>
                      {Math.abs(ly - cy) > 4 && <path d={`M${n.x0! - 2},${cy} L${n.x0! - 6},${cy} L${n.x0! - 10},${ly}`} fill="none" stroke="var(--line-2)" />}
                      <text x={n.x0! - 12} y={ly} textAnchor="end" dominantBaseline="middle" className="fill-fg text-[12px] font-medium">
                        <tspan x={n.x0! - 12} dy="-0.45em">{n.label}</tspan>
                        <tspan x={n.x0! - 12} dy="1.25em" className="num fill-fg-3 text-[11px] font-normal">{usd(n.usd)} · {n.extra}</tspan>
                      </text>
                    </>);
                  })() : (
                    <text x={n.x1! + 8} y={(n.y0! + n.y1!) / 2} dominantBaseline="middle" className={`text-[12px] ${n.flagged ? "fill-accent font-medium" : isOther ? "fill-fg-3" : "fill-fg-2"}`}>
                      <tspan className="num fill-fg">{usd(n.usd)}</tspan>
                      <tspan dx="6">{trunc(n.label, Math.floor(Math.min(300, Math.max(150, width * 0.3)) / 7) - 8)}</tspan>
                    </text>
                  )}
                  <title>{isTier ? `${n.label}: ${TIER_HINT[n.id.slice(2) as Tier]}` : n.label}</title>
                </g>
              );
            })}
          </svg>
          <canvas ref={canvas} className="pointer-events-none absolute inset-0" style={{ width, height }} aria-hidden />
        </>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(8, n - 1))}…` : s);

export function CurrentTable({ data }: { data: Flows }) {
  const name = new Map(data.markets.map((m) => [m.id, m.id === "other" ? m.question : marketTitle(m.question, m.id)]));
  const named = data.links.filter((l) => l.market !== "other").sort((a, b) => b.usd - a.usd).slice(0, 40);
  const rest = data.links.filter((l) => l.market === "other");
  const restUsd = rest.reduce((a, l) => a + l.usd, 0), restWallets = rest.reduce((a, l) => a + l.wallets, 0);
  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface text-left text-xs text-fg-3"><tr><th className="px-4 py-2 font-medium">From</th><th className="font-medium">Market</th><th className="font-medium">Side</th><th className="px-4 text-right font-medium">Bought</th><th className="px-4 text-right font-medium">Wallets</th></tr></thead>
        <tbody>{named.map((l, i) => (
          <tr key={i} className="border-t border-line">
            <td className="px-4 py-1.5 text-fg-2">{TIER_LABEL[l.tier]}</td><td className="max-w-[40ch] truncate text-fg">{name.get(l.market)}</td>
            <td className={l.side === "YES" ? "text-yes" : "text-no"}>{l.side}</td>
            <td className="num px-4 text-right">{usd(l.usd)}</td><td className="num px-4 text-right">{l.wallets}</td>
          </tr>))}
          {restUsd > 0 && (
            <tr className="border-t border-line bg-white/[0.015] text-fg-3">
              <td className="px-4 py-1.5">Everyone</td><td className="max-w-[40ch] truncate">{name.get("other") ?? "All other markets"}</td><td>both</td>
              <td className="num px-4 text-right">{usd(restUsd)}</td><td className="num px-4 text-right">{restWallets}</td>
            </tr>
          )}</tbody>
      </table>
    </div>
  );
}
