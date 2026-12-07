// Flow graph (Arkham-style): a hub (a market outcome, or a wallet) with nodes around it: the most important on the
// right, the next tier on the left (or wherever a node's `place` puts it). Each node is a dark disc showing its image
// or a short label, joined to the hub by a bundle of thin curved lines (one per trade, up to 6): blue = YES money,
// rose = NO money. Corner dots mark top traders (teal) and new wallets (amber); linked nodes share a coloured ring;
// a green/red ring marks a position that won/lost. Nodes float gently and burst out from the hub when a layout
// appears; a click opens a compact card whose content the page supplies.
// Performance: discs and the hub are pre-rendered sprites, lines are batched into a few strokes, ~30fps, and the
// loop stops when the graph is off screen (or never starts when animate=false).
import { forceCollide, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usd } from "../lib/format";
import { GROUP_HUES, type MapLink } from "./types";

export interface FlowNode {
  id: string; label: string; side: "YES" | "NO"; value: number; importance: number; trades: number;
  group?: number | null; image?: string | null; ring?: "good" | "bad" | null; place?: "right" | "left";
  badges?: { top?: boolean; fresh?: boolean; signal?: boolean };
  tip?: string;   // hover text (defaults to label)
}
export interface Hub { name: string; big: string; caption: string; image?: string | null }

type Node = SimulationNodeDatum & { id: string; n: FlowNode; r: number; side: "right" | "left"; phase: number; sprite?: HTMLCanvasElement };

interface Props {
  nodes: FlowNode[]; links: MapLink[]; hub: Hub; height?: number;
  highlight?: string | null; onHover?: (id: string | null) => void; renderCard?: (n: FlowNode) => ReactNode; animate?: boolean;
  sideLabels?: { YES: string; NO: string };
}

const RIGHT = 40, LEFT = 24;
const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";
const short = (s: string) => (s.length > 9 ? `${s.slice(0, 7)}…` : s);

function cover(c: CanvasRenderingContext2D, img: HTMLImageElement, r: number) {
  const s = Math.max((2 * r) / img.naturalWidth, (2 * r) / img.naturalHeight);
  c.drawImage(img, (-img.naturalWidth * s) / 2, (-img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
}

/** One disc, pre-rendered: an image (or a lit dark body with a short label), its ring, corner badges. */
function discSprite(n: FlowNode, r: number, dpr: number, img: HTMLImageElement | null): HTMLCanvasElement {
  const pad = 8; const size = Math.ceil((r + pad) * 2);
  const cv = document.createElement("canvas"); cv.width = size * dpr; cv.height = size * dpr;
  const c = cv.getContext("2d")!; c.scale(dpr, dpr); c.translate(size / 2, size / 2);
  const body = c.createRadialGradient(r * 0.45, -r * 0.1, r * 0.05, -r * 0.15, 0, r * 1.1);
  body.addColorStop(0, "#3b4452"); body.addColorStop(0.45, "#262d38"); body.addColorStop(1, "#171c24");
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fillStyle = body; c.fill();
  if (img) { c.save(); c.beginPath(); c.arc(0, 0, r - 1, 0, Math.PI * 2); c.clip(); cover(c, img, r - 1); c.restore(); }
  else {
    c.beginPath(); c.arc(0, 0, r - 0.8, -1.1, 1.1); c.strokeStyle = "rgba(220,228,240,0.22)"; c.lineWidth = 1.4; c.lineCap = "round"; c.stroke();
    c.font = `500 ${r >= 24 ? 9.5 : 8.5}px ${MONO}`; c.fillStyle = "rgba(230,235,240,0.92)"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(short(n.label), 0, 0.5);
  }
  const g = n.group ?? null;
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2);
  c.strokeStyle = n.ring === "good" ? "rgba(69,207,123,0.9)" : n.ring === "bad" ? "rgba(255,107,120,0.85)" : g != null ? `hsla(${GROUP_HUES[g % GROUP_HUES.length]},72%,62%,0.95)` : img ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.07)";
  c.lineWidth = n.ring || g != null ? 1.8 : 1; c.stroke();
  if (n.badges?.signal) { c.beginPath(); c.arc(0, 0, r + 4.5, 0, Math.PI * 2); c.strokeStyle = "rgba(45,212,191,0.4)"; c.lineWidth = 1; c.stroke(); }
  const dot = (x: number, y: number, col: string) => { c.beginPath(); c.arc(x, y, 3.6, 0, Math.PI * 2); c.fillStyle = col; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#0b0f14"; c.stroke(); };
  if (n.badges?.top) dot(r * 0.72, r * 0.72, "#2dd4bf");
  if (n.badges?.fresh) dot(-r * 0.72, r * 0.72, "#f2b13c");
  return cv;
}

/** The hub: an image in a teal ring with a label pill under it, or (no image) its name, a big figure and a caption. */
function hubSprite(hub: Hub, dpr: number, img: HTMLImageElement | null): HTMLCanvasElement {
  const r = 38, pad = 30, w = (r + pad) * 2, h = w + (img ? 26 : 0);
  const cv = document.createElement("canvas"); cv.width = w * dpr; cv.height = h * dpr;
  const c = cv.getContext("2d")!; c.scale(dpr, dpr); c.translate(w / 2, w / 2);
  c.save(); c.shadowColor = "rgba(45,212,191,0.35)"; c.shadowBlur = 24; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fillStyle = "#151b24"; c.fill(); c.restore();
  if (img) { c.save(); c.beginPath(); c.arc(0, 0, r - 1, 0, Math.PI * 2); c.clip(); cover(c, img, r - 1); c.restore(); }
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.strokeStyle = "rgba(45,212,191,0.9)"; c.lineWidth = 2; c.stroke();
  c.beginPath(); c.arc(0, 0, r + 6, 0, Math.PI * 2); c.strokeStyle = "rgba(45,212,191,0.15)"; c.lineWidth = 1; c.stroke();
  c.textAlign = "center"; c.textBaseline = "middle";
  const nm = hub.name.length > 16 ? `${hub.name.slice(0, 15)}…` : hub.name;
  if (img) {
    c.font = "600 10px 'Inter Variable', system-ui, sans-serif"; const nw = c.measureText(nm).width;
    c.font = `600 10.5px ${MONO}`; const bw = c.measureText(hub.big).width; const pw = nw + bw + 26; const py = r + 16;
    c.beginPath(); c.roundRect(-pw / 2, py - 10, pw, 20, 10); c.fillStyle = "#0c1219"; c.fill(); c.strokeStyle = "rgba(45,212,191,0.45)"; c.lineWidth = 1; c.stroke();
    c.font = "600 10px 'Inter Variable', system-ui, sans-serif"; c.fillStyle = "#e6ebf0"; c.textAlign = "left"; c.fillText(nm, -pw / 2 + 9, py + 0.5);
    c.font = `600 10.5px ${MONO}`; c.fillStyle = "#2dd4bf"; c.textAlign = "right"; c.fillText(hub.big, pw / 2 - 9, py + 0.5);
  } else {
    c.font = "500 9.5px 'Inter Variable', system-ui, sans-serif"; c.fillStyle = "rgba(200,208,218,0.95)"; c.fillText(nm.length > 13 ? `${nm.slice(0, 12)}…` : nm, 0, -12);
    c.font = `600 15px ${MONO}`; c.fillStyle = "#e6ebf0"; c.fillText(hub.big, 0, 3);
    c.font = `600 8px ${MONO}`; c.fillStyle = "rgba(96,165,250,0.95)"; c.fillText(hub.caption.toUpperCase(), 0, 17);
  }
  return cv;
}

/** Load images from public links (deduped); re-renders, debounced, as they arrive. Failed images are simply absent. */
function useImages(urls: Array<string | null | undefined>): Map<string, HTMLImageElement> {
  const [map, setMap] = useState(() => new Map<string, HTMLImageElement>());
  const key = [...new Set(urls.filter(Boolean) as string[])].sort().join("|");
  useEffect(() => {
    const list = key ? key.split("|") : []; const got = new Map<string, HTMLImageElement>(); let alive = true; let t = 0;
    const flush = () => { if (alive) setMap(new Map(got)); };
    for (const u of list) {
      const im = new Image(); im.referrerPolicy = "no-referrer"; im.decoding = "async";
      im.onload = () => { got.set(u, im); clearTimeout(t); t = window.setTimeout(flush, 120); };
      im.src = u;
    }
    return () => { alive = false; clearTimeout(t); };
  }, [key]);
  return map;
}

export function FlowGraph({ nodes, links, hub, height = 560, highlight, onHover, renderCard, animate = true, sideLabels }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(900);
  const [sel, setSel] = useState<{ n: Node; x: number; y: number } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; n: Node } | null>(null);
  const live = useRef<Array<{ n: Node; x: number; y: number }>>([]);
  const hov = useRef<string | null>(null); const hl = useRef(highlight); hl.current = highlight;
  const selRef = useRef<string | null>(null); selRef.current = sel?.n.id ?? null;
  const redraw = useRef<() => void>(() => {});
  const images = useImages([hub.image, ...nodes.slice(0, RIGHT + LEFT).map((n) => n.image)]);
  const hubImg = hub.image ? images.get(hub.image) ?? null : null;

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => { redraw.current(); }, [highlight]);

  const groupOf = useMemo(() => new Map(nodes.filter((n) => n.group != null).map((n) => [n.id, n.group!])), [nodes]);
  const peerLinks = useMemo(() => links.filter((l) => groupOf.has(l.source) && groupOf.has(l.target)), [links, groupOf]);

  // layout: right cloud (most important / placed right), left cloud (next tier / placed left); closer to the hub = more important
  const layout = useMemo(() => {
    const H = height; const hx = w * 0.46, hy = H / 2;
    const ranked = [...nodes].sort((a, b) => b.importance - a.importance);
    const placed = ranked.some((n) => n.place);
    const rightList = placed ? ranked.filter((n) => n.place !== "left").slice(0, RIGHT) : ranked.slice(0, RIGHT);
    const leftList = placed ? ranked.filter((n) => n.place === "left").slice(0, LEFT) : ranked.slice(RIGHT, RIGHT + LEFT);
    const place = (list: FlowNode[], side: "right" | "left"): Node[] => {
      const cx = side === "right" ? w * 0.79 : w * 0.15, rx = side === "right" ? w * 0.17 : w * 0.11, ry = H * (side === "right" ? 0.43 : 0.36);
      return list.map((n, i) => {
        const rr = Math.sqrt((i + 0.5) / list.length); const a = i * 2.39996;
        let hsh = 0; for (let k = 0; k < n.id.length; k++) hsh = (hsh * 31 + n.id.charCodeAt(k)) | 0;
        return { id: n.id, n, side, r: side === "right" ? 21 + 7 * n.importance : 17 + 5 * n.importance, phase: ((hsh >>> 0) % 628) / 100,
          x: cx + (side === "right" ? -1 : 1) * rx * 0.35 + Math.cos(a) * rr * rx, y: hy + Math.sin(a) * rr * ry };
      });
    };
    const ns = [...place(rightList, "right"), ...place(leftList, "left")];
    const tx = new Map(ns.map((n) => [n.id, { x: n.x!, y: n.y! }]));
    const sim = forceSimulation<Node>(ns)
      .force("x", forceX<Node>((n) => tx.get(n.id)!.x).strength(0.22)).force("y", forceY<Node>((n) => tx.get(n.id)!.y).strength(0.22))
      .force("collide", forceCollide<Node>((n) => n.r + 3).iterations(3)).stop();
    for (let i = 0; i < 220; i++) sim.tick();
    for (const n of ns) { n.x = Math.max(n.r + 8, Math.min(w - n.r - 8, n.x!)); n.y = Math.max(n.r + 8, Math.min(H - n.r - 8, n.y!)); }
    return { ns, hx, hy };
  }, [nodes, w, height]);

  // the burst starts when a new layout appears (first draw, outcome switch), not when e.g. an image arrives
  const bornRef = useRef(0);
  useEffect(() => { setSel(null); bornRef.current = performance.now(); }, [layout]);

  useEffect(() => {
    const cv = canvas.current; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1); const H = height;
    cv.width = w * dpr; cv.height = H * dpr; cv.style.width = `${w}px`; cv.style.height = `${H}px`;
    const { ns, hx, hy } = layout; const maxV = Math.max(1, ...ns.map((n) => n.n.value));
    for (const n of ns) n.sprite = discSprite(n.n, n.r, dpr, n.n.image ? images.get(n.n.image) ?? null : null);
    const hubCv = hubSprite({ name: hub.name, big: hub.big, caption: hub.caption }, dpr, hubImg); const hubW = hubCv.width / dpr, hubH = hubCv.height / dpr;
    const moving = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, visible = true, last = 0;
    const rank = new Map(ns.map((n, i) => [n.id, i / Math.max(1, ns.length)]));
    const backOut = (x: number) => { const k = 1.35; return 1 + (k + 1) * Math.pow(x - 1, 3) + k * Math.pow(x - 1, 2); };

    const draw = (now: number) => {
      const t = moving ? now / 1000 : 0; const c = ctx!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, H);
      const focus = hov.current ?? hl.current ?? selRef.current;
      const el = moving ? now - bornRef.current : 1e9;   // ms since this layout appeared
      const hubIn = Math.min(1, el / 260);
      const hubY = hy + Math.sin(t * 0.6) * 1.5;
      const pos = ns.map((n) => {
        const pr = Math.max(0, Math.min(1, (el - 160 - rank.get(n.id)! * 520) / 620)); const e = pr <= 0 ? 0 : backOut(pr);
        const fx = n.x! + Math.cos(t * 0.55 + n.phase) * 1.1, fy = n.y! + Math.sin(t * 0.8 + n.phase) * 2.2;
        return { n, x: hx + (fx - hx) * e, y: hubY + (fy - hubY) * e, k: Math.min(1, pr * 1.4) };
      });
      // lines, batched: (side, strength bucket) -> one path each
      const buckets = new Map<string, Path2D>();
      for (const p of pos) {
        if (p.k < 0.05) continue;
        const on = !focus || focus === p.n.id; const bucket = on ? Math.min(3, Math.floor(Math.sqrt(p.n.n.value / maxV) * 4)) : -1;
        const key = `${p.n.n.side}:${bucket}`; const path = buckets.get(key) ?? new Path2D(); buckets.set(key, path);
        const k = Math.max(1, Math.min(6, p.n.n.trades));
        const mx = (p.x + hx) / 2, my = (p.y + hubY) / 2; const dx = hx - p.x, dy = hubY - p.y; const len = Math.hypot(dx, dy) || 1;
        for (let i = 0; i < k; i++) {
          const off = (i - (k - 1) / 2) * 7 + (p.n.side === "left" ? -8 : 8);
          path.moveTo(p.x, p.y); path.quadraticCurveTo(mx + (-dy / len) * off, my + (dx / len) * off, hx, hubY);
        }
      }
      c.lineWidth = focus ? 1.05 : 0.8;
      for (const [key, path] of buckets) {
        const [side, b] = key.split(":"); const bucket = Number(b);
        const alpha = bucket < 0 ? 0.04 : 0.16 + 0.1 * bucket;
        c.strokeStyle = side === "YES" ? `hsla(214,85%,64%,${alpha})` : `hsla(350,85%,64%,${alpha})`; c.stroke(path);
      }
      if (peerLinks.length) {
        c.setLineDash([2, 3]); c.lineWidth = 1;
        for (const l of peerLinks) {
          const a = pos.find((p) => p.n.id === l.source), b = pos.find((p) => p.n.id === l.target); if (!a || !b) continue;
          c.strokeStyle = `hsla(${GROUP_HUES[(groupOf.get(l.source) ?? 0) % GROUP_HUES.length]},70%,62%,0.55)`;
          c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
        }
        c.setLineDash([]);
      }
      { const k = 0.6 + 0.4 * backOut(hubIn); c.globalAlpha = hubIn; c.drawImage(hubCv, hx - (hubW * k) / 2, hubY - (hubW * k) / 2, hubW * k, hubH * k); c.globalAlpha = 1; }
      for (const p of pos) {
        if (p.k <= 0) continue;
        const s = p.n.sprite!; const sz = (s.width / dpr) * (0.35 + 0.65 * p.k); const on = !focus || focus === p.n.id;
        c.globalAlpha = (on ? 1 : 0.35) * p.k; c.drawImage(s, p.x - sz / 2, p.y - sz / 2, sz, sz); c.globalAlpha = 1;
        if (selRef.current === p.n.id || hl.current === p.n.id || hov.current === p.n.id) {
          c.beginPath(); c.arc(p.x, p.y, p.n.r + 3, 0, Math.PI * 2); c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 1.4; c.stroke();
        }
      }
      live.current = pos.filter((q) => q.k >= 1);
    };
    redraw.current = () => { if (!moving) draw(performance.now()); };
    const frame = (now: number) => {
      raf = 0; if (!visible) return;
      if (now - last >= 1000 / 30) { last = now; draw(now); }
      raf = requestAnimationFrame(frame);
    };
    draw(performance.now());
    let io: IntersectionObserver | null = null;
    if (moving) {
      io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible && !raf) raf = requestAnimationFrame(frame); });
      io.observe(cv);
    }
    return () => { cancelAnimationFrame(raf); io?.disconnect(); redraw.current = () => {}; };
  }, [layout, w, height, hub.name, hub.big, hub.caption, hubImg, images, peerLinks, groupOf, animate]);

  const at = (e: React.MouseEvent) => {
    const b = canvas.current!.getBoundingClientRect(); const x = e.clientX - b.left, y = e.clientY - b.top;
    let best: { n: Node; x: number; y: number } | null = null; let bd = Infinity;
    for (const p of live.current) { const d = Math.hypot(p.x - x, p.y - y); if (d <= p.n.r + 2 && d < bd) { bd = d; best = p; } }
    return { best, x, y };
  };

  const card = sel && renderCard ? (() => {
    const W = 252, Hc = 230;
    const left = sel.x + sel.n.r + 12 + W > w ? sel.x - sel.n.r - 12 - W : sel.x + sel.n.r + 12;
    return { n: sel.n.n, left, top: Math.max(8, Math.min(height - Hc - 8, sel.y - Hc / 2)) };
  })() : null;

  return (
    <div ref={wrap} className="relative w-full select-none"
      style={{ height, backgroundImage: "radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1.3px)", backgroundSize: "28px 28px" }}>
      <canvas ref={canvas} role="img" aria-label={`Flow graph: ${Math.min(nodes.length, RIGHT + LEFT)} nodes around ${hub.name}`}
        className={animate && tip ? "cursor-pointer" : ""}
        onMouseMove={(e) => {
          if (!animate) return; const { best, x, y } = at(e); const id = best?.n.id ?? null;
          if (id !== hov.current) { hov.current = id; onHover?.(id); redraw.current(); }
          setTip(best ? { x, y, n: best.n } : null);
        }}
        onMouseLeave={() => { if (!animate) return; hov.current = null; onHover?.(null); setTip(null); redraw.current(); }}
        onClick={(e) => { if (!animate) return; const { best } = at(e); setSel(best && sel?.n !== best.n ? best : null); redraw.current(); }} />
      {tip && !sel && (
        <div className="pointer-events-none absolute z-10 max-w-[260px] rounded-md border border-white/10 bg-[#0b1018]/95 px-2 py-1 text-[11px] text-fg-2 shadow-lg"
          style={{ left: Math.min(tip.x + 12, w - 270), top: Math.max(4, tip.y - 32) }}>
          <span className="text-fg">{tip.n.n.tip ?? tip.n.n.label}</span> · <span className={tip.n.n.side === "YES" ? "text-yes" : "text-no"}>{sideLabels?.[tip.n.n.side] ?? tip.n.n.side}</span> · <span className="num">{usd(tip.n.n.value)}</span>
        </div>
      )}
      {card && (
        <div className="slide-in absolute z-20 w-[252px] rounded-xl border border-white/10 bg-[#0c1219] p-3 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.75)]" style={{ left: card.left, top: card.top }}>
          <button onClick={() => setSel(null)} className="absolute right-2 top-2 grid size-5 place-items-center rounded text-fg-3 hover:text-fg" aria-label="Close"><X className="size-3" /></button>
          {renderCard!(card.n)}
        </div>
      )}
    </div>
  );
}
