// First-visit tour of the dashboard. Four seconds after landing (and once the page has its data), a small welcome card
// in the centre offers the tour or a skip. Each stop then rings just the element it's about (the search input, a
// section's title, the nav) with a thin, softly pulsing teal border, and a small note with a pointer sits beside it.
// Runs once (localStorage); "Take the tour" in the account menu replays it from the first stop.
// Targets are marked with data-tour="...".
import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../lib/auth";

export const TOUR_KEY = "tell-tour-v2";
const STEPS = [
  { target: "search", title: "Search anything", body: "A market, a perp ticker or a wallet address. Every result opens its full read." },
  { target: "flows", title: "Where the money is going", body: "Live flows from skilled, new and everyday wallets into each market." },
  { target: "pm-signals", title: "Prediction market signals", body: "Each call is committed to Solana before the market resolves. Act on World in one click." },
  { target: "perp-signals", title: "Perps signals", body: "Skilled traders, high leverage and liquidation waves, graded on what the price did next." },
  { target: "nav", title: "Go deeper", body: "Every signal, market and top trader, and your own portfolio." },
];
const DELAY_MS = 4000;
export const startTour = () => window.dispatchEvent(new Event("tell:tour"));

type Rect = { left: number; top: number; width: number; height: number };

export function DashboardTour() {
  const user = useAuth((s) => s.user);
  // null: hidden; "welcome": the centred card; a number: the stop
  const [at, setAt] = useState<null | "welcome" | number>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const note = useRef<HTMLDivElement>(null); const [noteH, setNoteH] = useState(96);
  const end = () => { setAt(null); try { localStorage.setItem(TOUR_KEY, "done"); } catch { /* private mode */ } };

  useEffect(() => {
    if (!user) return;
    let seen = false; try { seen = localStorage.getItem(TOUR_KEY) === "done"; } catch { /* private mode */ }
    let t: number | undefined; let tries = 0;
    const ready = () => { if (document.querySelector('[data-tour="pm-signals"]') || ++tries > 40) setAt("welcome"); else t = window.setTimeout(ready, 400); };
    if (!seen) t = window.setTimeout(ready, DELAY_MS);
    const replay = () => setAt(0);
    window.addEventListener("tell:tour", replay);
    return () => { clearTimeout(t); window.removeEventListener("tell:tour", replay); };
  }, [user]);

  useEffect(() => {
    if (at == null) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") end();
      else if (at === "welcome") { if (e.key === "Enter") setAt(0); }
      else if (e.key === "ArrowRight") setAt(at < STEPS.length - 1 ? at + 1 : at);
      else if (e.key === "ArrowLeft") setAt(Math.max(0, at - 1));
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [at]);

  // find the element (waiting for it if the page is still loading), bring it into view, follow it
  useLayoutEffect(() => {
    if (typeof at !== "number") { setRect(null); return; }
    const target = STEPS[at]!.target; let el: HTMLElement | null = null; let poll: number | undefined; const timers: number[] = [];
    const measure = () => { if (!el) return; const r = el.getBoundingClientRect(); setRect({ left: r.left, top: r.top, width: r.width, height: r.height }); };
    const attach = () => {
      el = document.querySelector(`[data-tour="${target}"]`);
      if (!el) { setRect(null); poll = window.setTimeout(attach, 300); return; }
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (target === "nav") window.scrollTo({ top: 0, behavior: "smooth" });
      else window.scrollBy({ top: el.getBoundingClientRect().top - window.innerHeight * 0.3, behavior: "smooth" });
      measure(); timers.push(window.setTimeout(measure, 300), window.setTimeout(measure, 650), window.setTimeout(measure, 1000));
    };
    attach();
    window.addEventListener("scroll", measure, true); window.addEventListener("resize", measure);
    return () => { clearTimeout(poll); timers.forEach(clearTimeout); window.removeEventListener("scroll", measure, true); window.removeEventListener("resize", measure); };
  }, [at]);
  useLayoutEffect(() => { if (note.current) setNoteH(note.current.offsetHeight); }, [at, rect]);

  if (at == null) return null;

  if (at === "welcome") return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-[rgba(5,8,12,0.5)] motion-safe:animate-[tour-fade_300ms_ease-out_both]" role="dialog" aria-modal="true" aria-label="Dashboard tour">
      <div className="w-[320px] rounded-2xl border border-white/[0.08] bg-[#0b1118]/90 p-5 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] backdrop-blur-md motion-safe:animate-[tour-rise_400ms_ease-out_both]">
        <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-accent">
          <span className="size-1.5 rounded-full bg-accent motion-safe:animate-pulse" />Quick tour
        </div>
        <div className="mt-2 text-[15px] font-semibold tracking-[-0.01em] text-fg">Welcome to Tell</div>
        <p className="mt-1 text-[12px] leading-relaxed text-fg-3">A 30-second look around: where to search, where the money is moving, and the two signal feeds.</p>
        <div className="mt-4 flex items-center justify-end gap-1.5">
          <button onClick={end} className="h-7 rounded-md px-2.5 text-[11.5px] text-fg-3 transition hover:text-fg">Skip</button>
          <button onClick={() => setAt(0)} autoFocus className="h-7 rounded-md border border-accent/40 bg-accent/10 px-3 text-[11.5px] font-medium text-accent transition hover:bg-accent/20">Take the tour</button>
        </div>
      </div>
    </div>,
    document.body,
  );

  const s = STEPS[at]!; const PAD = 6, W = 248, GAP = 12, M = 12;
  const vw = window.innerWidth, vh = window.innerHeight;
  const ring = rect ? { left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 } : null;
  // the note: below the element, else above, else beside it; the pointer aims at the element's centre
  let pos = { left: vw / 2 - W / 2, top: vh / 2 - noteH / 2 }; let side: "below" | "above" | "right" | "left" | null = null;
  if (ring) {
    const cx = ring.left + ring.width / 2, cy = ring.top + ring.height / 2;
    const clampL = (l: number) => Math.min(vw - W - M, Math.max(M, l)), clampT = (t: number) => Math.min(vh - noteH - M, Math.max(M, t));
    if (ring.top + ring.height + GAP + noteH < vh - M) { side = "below"; pos = { left: clampL(cx - W / 2), top: ring.top + ring.height + GAP }; }
    else if (ring.top - GAP - noteH > M) { side = "above"; pos = { left: clampL(cx - W / 2), top: ring.top - GAP - noteH }; }
    else if (vw - (ring.left + ring.width) - GAP > W + M) { side = "right"; pos = { left: ring.left + ring.width + GAP, top: clampT(cy - noteH / 2) }; }
    else { side = "left"; pos = { left: Math.max(M, ring.left - GAP - W), top: clampT(cy - noteH / 2) }; }
  }
  const caret = ring && side ? (side === "below" || side === "above"
    ? { left: Math.min(W - 16, Math.max(10, ring.left + ring.width / 2 - pos.left - 4)), ...(side === "below" ? { top: -4.5 } : { bottom: -4.5 }) }
    : { top: Math.min(noteH - 16, Math.max(10, ring.top + ring.height / 2 - pos.top - 4)), ...(side === "right" ? { left: -4.5 } : { right: -4.5 }) }) : null;
  const caretBorder = side === "below" ? "border-l border-t" : side === "above" ? "border-r border-b" : side === "right" ? "border-l border-b" : "border-r border-t";

  return createPortal(
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label="Dashboard tour">
      {ring ? <>
        <div className="pointer-events-none fixed rounded-xl transition-all duration-500 ease-out" style={{ ...ring, boxShadow: "0 0 0 9999px rgba(5,8,12,0.5)" }} />
        <div className="pointer-events-none fixed rounded-xl border-[1.5px] border-accent/75 transition-all duration-500 ease-out motion-safe:animate-[tour-ring_1.9s_ease-out_infinite]" style={ring} />
      </> : <div className="fixed inset-0 bg-[rgba(5,8,12,0.5)]" />}
      <div ref={note} key={at} className="fixed w-[248px] rounded-[10px] border border-white/[0.07] bg-[#0b1118]/90 px-3 pb-2.5 pt-2.5 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.85)] backdrop-blur-md transition-[left,top] duration-500 ease-out motion-safe:animate-[tour-fade_250ms_ease-out_both]" style={pos}>
        {caret && <span aria-hidden className={`absolute size-2 rotate-45 border-white/[0.07] bg-[#0b1118] ${caretBorder}`} style={caret} />}
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-fg">{s.title}</div>
            <p className="mt-0.5 text-[11.5px] leading-snug text-fg-3">{s.body}</p>
          </div>
          <button onClick={end} aria-label="Skip tour" className="-mr-1 -mt-0.5 grid size-5 shrink-0 place-items-center rounded text-fg-3/70 transition hover:text-fg"><X className="size-3" /></button>
        </div>
        <div className="mt-2 flex items-center">
          <span className="num text-[10px] tracking-wide text-fg-3/80">{at + 1} / {STEPS.length}</span>
          <span className="ml-auto flex items-center gap-0.5">
            {at > 0 && <button onClick={() => setAt(at - 1)} className="h-6 rounded px-2 text-[11px] text-fg-3 transition hover:text-fg">Back</button>}
            <button onClick={() => (at === STEPS.length - 1 ? end() : setAt(at + 1))}
              className="h-6 rounded-md border border-accent/35 bg-accent/10 px-2.5 text-[11px] font-medium text-accent transition hover:bg-accent/20">
              {at === STEPS.length - 1 ? "Done" : "Next"}
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
