// Hero field (quiet version): a wall of market activity drifting in rows like a terminal tape. Too much to read, which
// is the point. Prediction-market lines are real trades from the last hour; perp lines are illustrative until perps
// ingestion exists (showcase.ts).
//
// - One lens wanders slowly on its own and magnifies only slightly (the pointer does nothing).
// - Every few seconds an example signal (showcase.ts) lights up teal in place, at its normal size, with a compact
//   clickable tooltip. Signals and the lens stay clear of the headline block (anything marked data-quiet).
import { ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { perpLine, SHOWCASE, type ShowcaseSignal } from "./showcase";

export interface HeroTrade { v: "w" | "p"; w: string; s: 0 | 1; y: 0 | 1; p: number; u: number; k: number | null; a: number | null; q: string | null }

interface Item { x: number; w: number; qw: number; q: string; n: string; long: boolean; sig?: ShowcaseSignal; tipBelow?: boolean }
interface Row { y: number; speed: number; items: Item[] }

const FONT_PX = 10.5, ROW_H = 23, GAP = 34, LENS_R = 140, LENS_MAG = 0.18, CYCLE_MS = 6500, SHOW_MS = 4600, FADE_MS = 700;
const TIP_W = 264, TIP_H = 46, PERP_SHARE = 0.24;
const SANS = "'Inter Variable', ui-sans-serif, system-ui, sans-serif";
const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `$${(x / 1e3).toFixed(1)}k` : x >= 10 ? `$${Math.round(x).toLocaleString("en-US")}` : `$${x.toFixed(2)}`);
const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

type Box = { l: number; t: number; r: number; b: number };
// rect: union of the headline block (for dimming); boxes: each element on its own (for keeping signals and the lens clear)
type Quiet = { cx: number; cy: number; rx: number; ry: number; rect: Box; boxes: Box[] };

export function TapeField({ trades, headline, onOpen }: {
  trades: HeroTrade[]; onOpen: () => void;
  headline: React.RefObject<HTMLElement | null>;   // the headline block: lines dim there; nothing paints over it
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLCanvasElement>(null);
  const lens = useRef<HTMLCanvasElement>(null);
  const hit = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const rows = useRef<Row[]>([]);
  const pool = useRef<{ list: HeroTrade[]; i: number }>({ list: [], i: 0 });
  const quietRef = useRef<Quiet | null>(null);
  const [active, setActive] = useState<{ sig: ShowcaseSignal; item: Item; phase: "in" | "out"; at: number } | null>(null);
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => { pool.current = { list: [...trades].filter((t) => t.q).sort(() => Math.random() - 0.5), i: 0 }; }, [trades]);

  useEffect(() => {
    const el = wrap.current, fc = field.current, lc = lens.current; if (!el || !fc || !lc) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fx = fc.getContext("2d")!, lx = lc.getContext("2d")!;
    let W = 0, H = 0;
    const measure = document.createElement("canvas").getContext("2d")!;
    const widths = (it: Pick<Item, "q" | "n">, px = FONT_PX) => {
      measure.font = `400 ${px}px ${SANS}`; const qw = measure.measureText(it.q).width;
      measure.font = `400 ${px}px ${MONO}`; return { qw, w: qw + 10 + measure.measureText(it.n).width };
    };
    const make = (x: number): Item | null => {
      let base: Pick<Item, "q" | "n" | "long">;
      const p = pool.current;
      if (Math.random() < PERP_SHARE || !p.list.length) { const l = perpLine(); base = { q: l.q, n: l.n, long: l.long }; }
      else { const t = p.list[p.i % p.list.length]!; p.i++; base = { q: t.q!, n: `${usd(t.u)} ${t.s ? "" : "sold "}${t.y ? "YES" : "NO"} ${Math.round(t.p * 100)}¢`, long: !!t.y }; }
      return { x, ...base, ...widths(base) };
    };
    const layout = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1); W = el.clientWidth; H = el.clientHeight;
      for (const c of [fc, lc]) { c.width = W * dpr; c.height = H * dpr; c.style.width = `${W}px`; c.style.height = `${H}px`; }
      fx.setTransform(dpr, 0, 0, dpr, 0, 0); lx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.ceil(H / ROW_H) + 1; const old = rows.current;
      rows.current = Array.from({ length: n }, (_, r) => {
        if (old[r]) return { ...old[r]!, y: 14 + r * ROW_H };
        const row: Row = { y: 14 + r * ROW_H, speed: (5 + Math.random() * 9) * (r % 2 ? 1 : 0.8), items: [] };
        let x = -Math.random() * 300;
        while (x < W + 400) { const it = make(x); if (!it) break; row.items.push(it); x += it.w + GAP; }
        return row;
      });
    };
    let colors = { fg: "", fg2: "", fg3: "", yes: "", no: "", accent: "", bg: "" };
    const readColors = () => { colors = { fg: css("--fg"), fg2: css("--fg-2"), fg3: css("--fg-3"), yes: css("--yes"), no: css("--no"), accent: css("--accent"), bg: css("--bg") }; };
    readColors();
    const themeObs = new MutationObserver(readColors); themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const ro = new ResizeObserver(() => { layout(); paint(performance.now(), 0); }); ro.observe(el);
    layout();

    // the headline block's live box (it moves as fonts and numbers load), including anything marked data-quiet
    let lastQuiet = 0;
    const readQuiet = (now: number, force = false) => {
      if (!force && now - lastQuiet < 250 && quietRef.current) return; lastQuiet = now;
      const box = headline.current; if (!box) return;
      const w = el.getBoundingClientRect(); let l = Infinity, tp = Infinity, r = -Infinity, b = -Infinity;
      const boxes: Box[] = [];
      for (const n of Array.from(box.querySelectorAll("dl, h1, p, [data-quiet]"))) {
        const q = n.getBoundingClientRect(); if (!q.width) continue;
        // text elements: use the text's own width (a wrapping <p> can be far wider than its lines)
        const range = n.tagName === "P" || n.tagName === "H1" ? (() => { const rg = document.createRange(); rg.selectNodeContents(n); return rg.getBoundingClientRect(); })() : q;
        boxes.push({ l: range.left - w.left, t: q.top - w.top, r: range.right - w.left, b: q.bottom - w.top });
        l = Math.min(l, range.left); tp = Math.min(tp, q.top); r = Math.max(r, range.right); b = Math.max(b, q.bottom);
      }
      if (!Number.isFinite(l)) return;
      const rect = { l: l - w.left, t: tp - w.top, r: r - w.left, b: b - w.top };
      quietRef.current = { cx: (rect.l + rect.r) / 2, cy: (rect.t + rect.b) / 2, rx: (rect.r - rect.l) * 0.56, ry: (rect.b - rect.t) * 0.6, rect, boxes };
    };
    const quietness = (x: number, y: number) => {   // 0 = inside the headline area, 1 = clear of it
      const q = quietRef.current; if (!q) return 1;
      const d = ((x - q.cx) / q.rx) ** 2 + ((y - q.cy) / q.ry) ** 2;
      return Math.min(1, Math.max(0, (d - 0.55) / 0.9));
    };
    const rowOf = (it: Item) => rows.current.find((r) => r.items.includes(it));
    // reveal progress, on the same clock the signal was fired with (performance.now()); the rAF timestamp can lag
    // behind it, which kept the reveal at 0 and the tooltip invisible
    const rampOf = (_frameTime: number) => {
      const now = performance.now();
      const a = activeRef.current; if (!a) return 0;
      const r = a.phase === "in" ? (now - a.at) / 600 : 1 - (now - a.at) / FADE_MS;   // clamped: frame time can precede the fire time
      return Math.min(1, Math.max(0, r));
    };

    // one slow, wandering lens that keeps to the open tape (outside the headline block)
    const t0 = performance.now();
    const wander = (now: number) => {
      const s = (now - t0) / 1000; const R = quietRef.current?.rect;
      let x = W * (0.5 + 0.42 * Math.sin(s * 0.09)); const y = H * (0.5 + 0.38 * Math.sin(s * 0.15 + 0.8));
      if (R && x > R.l - 60 && x < R.r + 60 && y > R.t - 60 && y < R.b + 60) x = x < (R.l + R.r) / 2 ? R.l - 140 : R.r + 140;
      return { x, y };
    };
    let lensPos = { x: 0, y: 0, init: false };

    const paint = (now: number, dt: number) => {
      readQuiet(now);
      const a = activeRef.current; const act = a?.item; const ramp = rampOf(now);
      for (const row of rows.current) {
        if (dt > 0) for (const it of row.items) it.x -= row.speed * dt * (it === act ? 0.35 : 1);   // the signal line slows down
        while (row.items.length && row.items[0]!.x + row.items[0]!.w < -40) {
          const gone = row.items.shift()!; if (gone === act) { row.items.unshift(gone); break; }
          const last = row.items[row.items.length - 1]; const it = make(last ? last.x + last.w + GAP : W);
          if (it) row.items.push(it);
        }
      }

      // field
      fx.clearRect(0, 0, W, H);
      fx.textBaseline = "middle";
      for (const row of rows.current) {
        for (const it of row.items) {
          if (it.x > W + 10 || it.x + it.w < -10) continue;
          const al = 0.04 + 0.17 * quietness(it.x + it.w / 2, row.y);
          if (it === act) {
            // the signal: same size, teal, a touch heavier, softly glowing
            fx.globalAlpha = Math.max(al, 0.95 * ramp); fx.shadowColor = colors.accent; fx.shadowBlur = 14 * ramp;
            fx.fillStyle = ramp > 0.05 ? colors.accent : colors.fg3; fx.font = `500 ${FONT_PX + 0.5}px ${SANS}`;
            fx.fillText(it.q, it.x, row.y);
            fx.font = `500 ${FONT_PX + 0.5}px ${MONO}`; fx.fillText(it.n, it.x + it.qw + 10, row.y);
            fx.shadowBlur = 0; continue;
          }
          fx.globalAlpha = al; fx.fillStyle = colors.fg3; fx.font = `400 ${FONT_PX}px ${SANS}`;
          fx.fillText(it.q, it.x, row.y);
          fx.globalAlpha = al * 1.25; fx.fillStyle = colors.fg2; fx.font = `400 ${FONT_PX}px ${MONO}`;
          fx.fillText(it.n, it.x + it.qw + 10, row.y);
        }
      }
      fx.globalAlpha = 1;

      // the quiet lens: slight magnification and brightening, nothing else
      lx.clearRect(0, 0, W, H);
      if (!reduced) {
        const w = wander(now);
        if (!lensPos.init) lensPos = { ...w, init: true };
        const k = 1 - Math.pow(0.05, dt); lensPos.x += (w.x - lensPos.x) * k; lensPos.y += (w.y - lensPos.y) * k;
        const L = lensPos;
        const mask = `radial-gradient(circle ${LENS_R * 1.25}px at ${L.x}px ${L.y}px, #000 45%, transparent 100%)`;
        lc.style.maskImage = mask; lc.style.setProperty("-webkit-mask-image", mask);
        const boxes = quietRef.current?.boxes ?? [];
        lx.save();

        lx.globalAlpha = 0.6; lx.fillStyle = colors.bg; lx.beginPath(); lx.arc(L.x, L.y, LENS_R * 1.25, 0, Math.PI * 2); lx.fill();
        lx.textBaseline = "middle";
        for (const row of rows.current) {
          const dy = row.y - L.y; if (Math.abs(dy) > LENS_R * 1.2) continue;
          for (const it of row.items) {
            if (it === act) continue;
            const dx = it.x + it.w / 2 - L.x, d = Math.hypot(dx, dy); if (d > LENS_R * 1.25) continue;
            const kk = Math.max(0, 1 - d / (LENS_R * 1.25)); const s = 1 + LENS_MAG * kk * kk;
            const px = L.x + dx * (1 + (s - 1) * 0.6) - (it.w * s) / 2, py = L.y + dy * (1 + (s - 1) * 0.6);
            const alpha = 0.12 + 0.28 * kk;
            lx.globalAlpha = alpha; lx.fillStyle = colors.fg2; lx.font = `400 ${FONT_PX * s}px ${SANS}`;
            lx.fillText(it.q, px, py);
            lx.globalAlpha = alpha * 0.9; lx.fillStyle = it.long ? colors.yes : colors.no; lx.font = `400 ${FONT_PX * s}px ${MONO}`;
            lx.fillText(it.n, px + (it.qw + 10) * s, py);
          }
        }
        lx.restore(); lx.globalAlpha = 1;
        // never paint over the headline block: erase the lens inside each element's box
        lx.globalCompositeOperation = "destination-out";
        for (const q of boxes) lx.fillRect(q.l - 24, q.t - 20, q.r - q.l + 48, q.b - q.t + 40);
        lx.globalCompositeOperation = "source-over";
      }

      // clickable area over the signal line, and its tooltip
      const row = act ? rowOf(act) : undefined;
      if (a && act && row && hit.current && tip.current) {
        hit.current.style.transform = `translate(${act.x - 6}px, ${row.y - 11}px)`; hit.current.style.width = `${act.w + 12}px`;
        const th = tip.current.offsetHeight; const tx = Math.max(12, Math.min(W - TIP_W - 12, act.x + act.w / 2 - TIP_W / 2));
        tip.current.style.transform = `translate(${tx}px, ${act.tipBelow ? row.y + 16 : row.y - 16 - th}px)`;
        tip.current.style.setProperty("--arrow-x", `${Math.max(14, Math.min(TIP_W - 14, act.x + act.w / 2 - tx))}px`);
        tip.current.style.opacity = String(Math.min(1, Math.max(0, (ramp - 0.35) / 0.65)));
      } else if (tip.current) tip.current.style.opacity = "0";
    };

    // an example signal every few seconds, on a visible line whose tooltip stays clear of the headline block
    let sigIdx = Math.floor(Math.random() * SHOWCASE.length);
    const fire = () => {
      readQuiet(performance.now(), true);
      const sig = SHOWCASE[sigIdx++ % SHOWCASE.length]!;
      const boxes = quietRef.current?.boxes ?? []; const pad = 30;
      const hits = (l: number, t: number, r: number, b: number) => boxes.some((R) => l < R.r + pad && r > R.l - pad && t < R.b + pad && b > R.t - pad);
      const floor = H - 150;   // the logo band covers the bottom of the hero
      const { qw, w } = widths({ q: sig.line, n: sig.tag }, FONT_PX + 0.5);
      const options: Array<{ it: Item; below: boolean }> = [];
      for (const row of rows.current) {
        if (row.y < 90 || row.y > floor - 10) continue;
        for (const it of row.items) {
          if (it.x < 24 || it.x + w > W - 24 || hits(it.x - 40, row.y - 14, it.x + w + 10, row.y + 14)) continue;
          const tx = Math.max(12, Math.min(W - TIP_W - 12, it.x + w / 2 - TIP_W / 2));
          const below = row.y + 16 + TIP_H < floor && !hits(tx, row.y + 16, tx + TIP_W, row.y + 16 + TIP_H);
          const above = row.y - 16 - TIP_H > 70 && !hits(tx, row.y - 16 - TIP_H, tx + TIP_W, row.y - 16);
          if (below || above) options.push({ it, below });
        }
      }
      const pick = options[Math.floor(Math.random() * options.length)];
      if (!pick) { if (import.meta.env.DEV) console.debug("hero signal: no clear spot this cycle"); return; }
      const item = pick.it;
      Object.assign(item, { q: sig.line, n: sig.tag, long: sig.long, qw, w, sig, tipBelow: pick.below });
      setActive({ sig, item, phase: "in", at: performance.now() });
      setTimeout(() => setActive((x) => (x && x.item === item ? { ...x, phase: "out", at: performance.now() } : x)), SHOW_MS);
      setTimeout(() => setActive((x) => (x && x.item === item ? null : x)), SHOW_MS + FADE_MS);
    };
    const first = setTimeout(fire, 2200); const cyc = setInterval(fire, CYCLE_MS);

    let raf = 0, last = performance.now();
    const frame = (now: number) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; paint(now, dt); raf = requestAnimationFrame(frame); };
    let still = 0;
    if (reduced) { paint(performance.now(), 0); still = window.setInterval(() => paint(performance.now(), 0), 250); }
    else raf = requestAnimationFrame(frame);
    const vis = () => { if (document.hidden) cancelAnimationFrame(raf); else if (!reduced) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    document.addEventListener("visibilitychange", vis);
    return () => {
      cancelAnimationFrame(raf); clearInterval(still); clearTimeout(first); clearInterval(cyc); ro.disconnect(); themeObs.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  const sig = active?.sig;
  const below = active?.item.tipBelow ?? true;
  return (
    <div ref={wrap} className="absolute inset-0 overflow-hidden">
      <canvas ref={field} className="absolute inset-0" aria-hidden />
      <canvas ref={lens} className="pointer-events-none absolute inset-0" aria-hidden />
      {sig && (
        <>
          <button ref={hit} onClick={onOpen} aria-label={`Example signal: ${sig.sentence}`} className="absolute left-0 top-0 z-10 h-[22px] cursor-pointer rounded-md" />
          <div ref={tip} className="absolute left-0 top-0 z-10 opacity-0" style={{ width: TIP_W }}>
            <button onClick={onOpen}
              className="group relative flex w-full items-center gap-2.5 rounded-lg border border-line-2 bg-surface px-3 py-2 text-left shadow-[0_12px_32px_-12px_rgba(0,0,0,0.8)] transition duration-200 hover:-translate-y-px hover:border-accent/50 hover:bg-surface-2">
              <span aria-hidden className={`absolute size-2 rotate-45 border-line-2 bg-surface transition group-hover:border-accent/50 group-hover:bg-surface-2 ${below ? "-top-[5px] border-l border-t" : "-bottom-[5px] border-b border-r"}`}
                style={{ left: "calc(var(--arrow-x, 50%) - 4px)" }} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 whitespace-nowrap font-mono text-[8.5px] uppercase tracking-[0.13em] text-fg-3">
                  <span className="size-1 rounded-full bg-accent" /><span className="text-accent">Signal {sig.score}</span><span>· {sig.venue}</span>
                </span>
                <span className="mt-0.5 block truncate text-[11.5px] text-fg/90">{sig.sentence}</span>
              </span>
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-surface-2 text-fg-3 transition group-hover:bg-accent group-hover:text-bg">
                <ArrowUpRight className="size-3.5" aria-hidden />
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
