// Small shared pieces for the intel pages.
import { ArrowUpRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** A venue-hosted image (public link) with a graceful fallback: initials, or whatever `fallback` renders. */
export function RemoteImg({ src, alt, className = "", fallback }: { src: string | null | undefined; alt: string; className?: string; fallback?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <>{fallback ?? <span className={`grid place-items-center bg-surface-3 text-[10px] font-semibold text-fg-2 ${className}`} aria-label={alt}>{alt.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>}</>;
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
}

/** Score gauge: a 270° arc with a teal gradient, the number in the middle. */
export function Gauge({ score, size = 96, muted = false }: { score: number; size?: number; muted?: boolean }) {
  const id = useId().replace(/:/g, "");
  const sw = size < 80 ? 5 : 7; const r = size / 2 - sw; const c = 2 * Math.PI * r; const arc = c * 0.75; const f = Math.max(0, Math.min(100, score)) / 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`Signal strength ${score} of 100`}>
      <svg width={size} height={size} className="rotate-[135deg]">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={muted ? "#5e6a78" : "#2dd4bf"} /><stop offset="1" stopColor={muted ? "#7d8a99" : "#34d399"} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${arc} ${c}`} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#g${id})`} strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${arc * f} ${c}`}
          style={{ filter: muted ? undefined : "drop-shadow(0 0 4px rgba(45,212,191,0.3))" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <div className="text-center leading-none">
          <span className={`num font-semibold tracking-tight text-fg ${size < 80 ? "text-[19px]" : "text-[28px]"}`}>{score}</span>
          {size >= 80 && <div className="num mt-1 text-[10px] text-fg-3">/ 100</div>}
        </div>
      </div>
    </div>
  );
}

// ---------- World: where Tell's users act on a read ----------
export interface WorldLinkT { status: "found" | "self" | "none"; id: string | null; question: string | null; url: string | null; exact?: boolean }
const WSIZE = {
  chip: { box: "h-5 gap-1 px-1.5 text-[10px]", img: "size-3" },
  xs: { box: "h-6 gap-1 px-2 text-[10.5px]", img: "size-3.5" },
  sm: { box: "h-7 gap-1.5 px-2.5 text-[11.5px]", img: "size-4" },
  md: { box: "h-9 gap-2 px-3.5 text-[12.5px]", img: "size-[18px]" },
} as const;
/** "Predict on World" for a market listed on World; a quiet "Not on World" when it isn't. */
export function WorldButton({ link, size = "sm", className = "", label }: { link: WorldLinkT | null | undefined; size?: keyof typeof WSIZE; className?: string; label?: string }) {
  if (!link) return null;
  const s = WSIZE[size]; const logo = `${import.meta.env.BASE_URL}brand/sources/world.png`;
  if (link.status === "none") return (
    <span title="We couldn't find this market on World" className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-dashed border-white/[0.12] text-fg-3 ${s.box} ${className}`}>
      <img src={logo} alt="" className={`${s.img} rounded-full opacity-50 grayscale`} />Not on World
    </span>
  );
  return (
    <a href={link.url ?? "https://world.xyz"} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={link.exact === false ? `On World as "${link.question}". Opens World; search for it there.` : link.question ? `On World: ${link.question}` : "Open on World"}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-[#f2f5f8] font-semibold text-[#0b0f14] shadow-[0_8px_24px_-12px_rgba(255,255,255,0.45)] transition hover:bg-white ${s.box} ${className}`}>
      <img src={logo} alt="" className={`${s.img} rounded-full`} />{label && link.exact !== false ? label : size === "xs" || size === "chip" ? "World" : link.exact === false ? "Find on World" : "Predict on World"}<ArrowUpRight className="size-3 opacity-70" />
    </a>
  );
}

// ---------- Phoenix: where Tell's users act on a perps read ----------
/** "Trade on Phoenix" for a perp Phoenix lists (phoenix.trade/markets/<SYMBOL>). Renders nothing for other markets. */
export function PhoenixButton({ market, venues, size = "sm", className = "", label }: { market: string; venues: string[] | null | undefined; size?: keyof typeof WSIZE; className?: string; label?: string }) {
  if (!venues?.includes("phoenix")) return null;
  const s = WSIZE[size]; const sym = market.replace(/-PERP$/, "");
  return (
    <a href={`https://phoenix.trade/markets/${encodeURIComponent(sym)}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={`Trade ${sym} on Phoenix`}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-[#ff8a3d] font-semibold text-[#1a0d03] shadow-[0_8px_24px_-12px_rgba(255,138,61,0.6)] transition hover:bg-[#ff9c58] ${s.box} ${className}`}>
      <img src={`${import.meta.env.BASE_URL}brand/sources/phoenix.png`} alt="" className={`${s.img} rounded-[4px]`} />{label ?? (size === "xs" || size === "chip" ? "Phoenix" : "Trade on Phoenix")}<ArrowUpRight className="size-3 opacity-70" />
    </a>
  );
}

/** A model's reading as a header pill, with a quiet hover card: what it says now, and how well it did when tested.
 *  The card is drawn above the page (portal), so a header that clips its overflow can't cut it off. */
export function ModelPill({ icon, label, value, level, children, tested, model }: {
  icon: ReactNode; label: string; value: string; level: "high" | "elevated" | "normal"; children?: ReactNode; tested: string; model: string;
}) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const show = (e: { currentTarget: HTMLElement }) => { const r = e.currentTarget.getBoundingClientRect(); setAt({ left: Math.min(r.left, window.innerWidth - 316), top: r.bottom + 8 }); };
  const tone = level === "high" ? "border-crit/40 bg-crit/10 text-crit" : level === "elevated" ? "border-heat-2/40 bg-heat-2/10 text-heat-2" : "border-white/[0.08] bg-white/[0.03] text-fg-2";
  return (
    <>
      <span tabIndex={0} onMouseEnter={show} onFocus={show} onMouseLeave={() => setAt(null)} onBlur={() => setAt(null)}
        className={`inline-flex h-8 cursor-default items-center gap-1.5 rounded-full border px-3 text-[12.5px] outline-none transition hover:border-white/[0.16] ${tone}`}>
        {level !== "normal" && <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" />}
        {icon}<span className="text-fg-2">{label}</span><span className="font-medium">{value}</span>
      </span>
      {at && createPortal(
        <span role="tooltip" style={at} className="pointer-events-none fixed z-[80] block w-[300px] rounded-xl border border-white/[0.08] bg-[#0b1118]/95 p-3 text-[11.5px] leading-relaxed text-fg-3 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)] backdrop-blur-md motion-safe:animate-[tour-fade_150ms_ease-out_both]">
          {children && <span className="block text-[12px] text-fg-2">{children}</span>}
          <span className="mt-2 block border-t border-white/[0.06] pt-2"><span className="font-medium text-fg-2">How good is it? </span>{tested}</span>
          <span className="mt-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-fg-3/70">Tell model · {model}</span>
        </span>, document.body)}
    </>
  );
}
