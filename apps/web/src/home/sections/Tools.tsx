// "A tool for every question": a bento grid of cards, each led by a visual built from the product's own pieces and real
// logos (World, Polymarket, Jupiter, Phoenix, Telegram), so each card shows what the tool looks like, not a diagram.
import { ArrowLeft, ArrowRight, ArrowUpRight, Bell, Fingerprint, GitBranch, Layers, LineChart, Radio, ShieldCheck, Zap, type LucideIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { Glyph } from "../../components/Addr";
import { DEMO_IMAGE } from "../demoMarket";
import { SectionHead, useInView } from "./common";

const BASE = import.meta.env.BASE_URL;
const logo = (name: string) => `${BASE}brand/sources/${name}.png`;

function Card({ icon: Icon, title, line, children, className = "", visual = "h-[270px]", soon }: { icon: LucideIcon; title: string; line: string; children: ReactNode; className?: string; visual?: string; soon?: boolean }) {
  return (
    <article className={`group relative flex shrink-0 snap-start flex-col overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-b from-surface/90 to-surface/40 transition duration-300 hover:-translate-y-0.5 hover:border-accent/25 hover:shadow-[0_24px_60px_-30px_rgba(45,212,191,0.45)] ${className}`}>
      <div className={`relative overflow-hidden ${visual}`}>
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(255,255,255,0.05),transparent_65%)]" />
        {children}
      </div>
      <div className="relative flex items-start gap-3 border-t border-white/[0.05] px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-fg-2 transition group-hover:border-accent/30 group-hover:text-accent"><Icon className="size-[17px]" strokeWidth={1.8} /></span>
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[15px] font-medium text-fg">{title}{soon && <span className="rounded-full border border-white/10 px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.12em] text-fg-3">soon</span>}</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-fg-3">{line}</p>
        </div>
      </div>
    </article>
  );
}

// ---------- Alerts: iOS notifications, Telegram ----------
function TelegramIcon({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden className="shrink-0">
      <defs><linearGradient id="tg-grad" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#3ec4ff" /><stop offset="1" stopColor="#6a5cff" /></linearGradient></defs>
      <rect width="48" height="48" rx="11" fill="url(#tg-grad)" />
      <path d="M11 23.5l23.5-9.3c1.1-.4 2.1.3 1.7 1.9l-4 18.5c-.3 1.3-1.1 1.6-2.2 1l-6-4.4-2.9 2.8c-.3.3-.6.6-1.2.6l.4-6.1 11.1-10c.5-.4-.1-.7-.7-.3l-13.7 8.6-5.9-1.8c-1.3-.4-1.3-1.3.3-1.9z" fill="#fff" />
    </svg>
  );
}
function Notif({ tone, title, body, badge, delay, on }: { tone: "glass" | "dark" | "light"; title: string; body: string; badge: number; delay: number; on: boolean }) {
  const face = tone === "glass" ? "bg-white/25 text-white ring-1 ring-white/35 backdrop-blur-md" : tone === "dark" ? "bg-[#1c1c1e] text-white ring-1 ring-white/10" : "bg-[#f1f2f4] text-[#111]";
  const under = tone === "glass" ? "bg-white/15" : tone === "dark" ? "bg-[#1c1c1e]/80" : "bg-white/70";
  return (
    <div className={`relative transition-all duration-700 ease-out ${on ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`} style={{ transitionDelay: `${delay}ms` }}>
      <div className={`absolute inset-x-4 -bottom-2 h-full rounded-[20px] ${under} opacity-60`} />
      <div className={`absolute inset-x-2 -bottom-1 h-full rounded-[20px] ${under}`} />
      <div className={`relative flex items-center gap-3 rounded-[20px] px-3.5 py-3 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.45)] ${face}`}>
        <span className="relative"><TelegramIcon size={38} />
          <span className="absolute -right-1.5 -top-1.5 grid size-[18px] place-items-center rounded-full bg-white text-[10px] font-bold text-black ring-2 ring-black/10">{badge}</span></span>
        <div className="min-w-0 flex-1"><div className="text-[13.5px] font-semibold leading-tight">{title}</div><div className={`truncate text-[12px] ${tone === "light" ? "text-[#555]" : "text-white/80"}`}>{body}</div></div>
        <span className={`self-start text-[11px] ${tone === "light" ? "text-[#888]" : "text-white/60"}`}>now</span>
      </div>
    </div>
  );
}
function VisualAlerts() {
  const [ref, on] = useInView<HTMLDivElement>(false, 0.3);
  return (
    <div ref={ref} className="absolute inset-0 flex flex-col justify-center gap-5 bg-gradient-to-b from-[#3b7a72] via-[#2d6680] to-[#1f4a6f] px-8">
      <Notif tone="glass" title="Tell · Signal" body="Top-1% wallet bought $14k YES on Fed cut" badge={2} delay={0} on={on} />
      <Notif tone="dark" title="Tell · Watchlist" body="Smart money flipped short on SOL-PERP" badge={1} delay={180} on={on} />
      <Notif tone="light" title="Tell · Your position" body="3% from liquidation on BTC-PERP" badge={3} delay={360} on={on} />
    </div>
  );
}

// ---------- Live signals ----------
function VisualSignals() {
  const rows: Array<[number, string, string, string, "world" | "phoenix" | null]> = [
    [86, "A 2-hour-old wallet staked $120k on YES at 31¢", "world", "Fresh wallet", "world"],
    [81, "Top-1% perps trader went short $595k of SOL at 59x", "jupiter", "Skilled trader", "phoenix"],
    [74, "Three linked wallets bought $340k YES within 10 min", "polymarket", "Linked wallets", "world"],
    [69, "Skilled money holds 71% on YES; the crowd holds 29%", "polymarket", "Smart vs crowd", null],
  ];
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-2 px-6">
      {rows.map(([s, t, v, type, act], i) => (
        <div key={t} className={`flex items-center gap-3 rounded-2xl border bg-[#0c1219]/90 px-3.5 py-2.5 ${i === 0 ? "border-accent/35 shadow-[0_0_30px_-14px_rgba(45,212,191,0.8)]" : "border-white/[0.06]"}`} style={{ opacity: 1 - i * 0.14 }}>
          <span className={`num grid size-9 shrink-0 place-items-center rounded-full border-2 text-[12px] font-semibold ${s >= 80 ? "border-accent text-accent" : "border-heat-2 text-heat-2"}`}>{s}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10.5px] text-fg-3"><img src={logo(v)} alt="" className="size-3.5 rounded-full" /><span className="text-accent">{type}</span>· just now</div>
            <div className="truncate text-[13px] text-fg">{t}</div>
          </div>
          {act === "world" && <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#f2f5f8] px-2 py-1 text-[10.5px] font-semibold text-[#0b0f14]"><img src={logo("world")} alt="" className="size-3.5 rounded-full" />World<ArrowUpRight className="size-3" /></span>}
          {act === "phoenix" && <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#ff8a3d] px-2 py-1 text-[10.5px] font-semibold text-[#1a0d03]"><img src={logo("phoenix")} alt="" className="size-3.5 rounded-[3px]" />Phoenix<ArrowUpRight className="size-3" /></span>}
        </div>
      ))}
    </div>
  );
}

// ---------- Wallet intelligence ----------
function VisualWallet() {
  const pts = [2, 3, 3, 4, 3, 5, 6, 6, 8, 12, 19, 22, 22, 23];
  const d = pts.map((p, i) => `${i ? "L" : "M"}${(i / (pts.length - 1)) * 240},${70 - p * 2.6}`).join(" ");
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-3 px-6">
      <div className="flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-full bg-gradient-to-br from-surface-2 to-surface ring-1 ring-white/10"><Glyph address="0xaa9f65acf563e0c257b5ba92e6d52301311f0df3" skill={0.99} size={36} /></span>
        <div><div className="num text-[13px] text-fg">0xaa9f…0df3</div><div className="num text-[18px] font-semibold leading-tight text-good">+$44.6k</div></div>
        <span className="ml-auto rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10.5px] text-accent">top 1%</span>
      </div>
      <svg viewBox="0 0 240 72" className="h-16 w-full" aria-hidden>
        <defs><linearGradient id="wl-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--good)" stopOpacity="0.3" /><stop offset="1" stopColor="var(--good)" stopOpacity="0" /></linearGradient></defs>
        <path d={`${d} L240,72 L0,72 Z`} fill="url(#wl-fill)" /><path d={d} fill="none" stroke="var(--good)" strokeWidth={1.8} />
      </svg>
      <div className="flex flex-wrap gap-1.5 text-[10.5px]">{["Politics specialist", "39% won", "+52¢ edge"].map((t) => <span key={t} className="rounded-full bg-white/[0.05] px-2 py-0.5 text-fg-2">{t}</span>)}</div>
    </div>
  );
}

// ---------- Linked wallets ----------
function VisualLinked() {
  const kids = [[60, 50], [200, 48], [40, 140], [220, 150], [130, 30], [130, 190], [95, 170], [170, 172]];
  const addr = ["0x71ed", "0x3a8a", "0xde58", "0xe8dc", "0x9f13", "0x44c2", "0x0d6a", "0xbb17"];
  return (
    <div className="absolute inset-0 grid place-items-center">
      <svg viewBox="0 0 260 220" className="h-full w-full" aria-hidden>
        <circle cx={130} cy={108} r={92} fill="none" stroke="hsl(318 72% 62%)" strokeOpacity={0.2} strokeDasharray="3 5" />
        {kids.map(([x, y], i) => <line key={i} x1={130} y1={108} x2={x} y2={y} stroke="hsl(318 72% 62%)" strokeOpacity={i < 5 ? 0.5 : 0.22} strokeWidth={i < 5 ? 1.3 : 0.8} />)}
        {kids.map(([x, y], i) => (
          <g key={i}><circle cx={x} cy={y} r={i < 5 ? 11 : 8} fill="#1b2230" stroke="hsl(318 72% 62%)" strokeOpacity={0.8} strokeWidth={1.4} />
            {i < 5 && <text x={x} y={y + 3} textAnchor="middle" className="fill-fg-2 text-[6.5px]" style={{ fontFamily: "var(--font-mono)" }}>{addr[i]}</text>}</g>
        ))}
        <circle cx={130} cy={108} r={18} fill="hsl(318 72% 62% / .18)" stroke="hsl(318 72% 62%)" strokeWidth={1.6} />
        <text x={130} y={106} textAnchor="middle" className="fill-fg text-[7.5px] font-semibold">FUNDER</text><text x={130} y={115} textAnchor="middle" className="fill-fg-3 text-[6.5px]">8 wallets</text>
      </svg>
    </div>
  );
}

// ---------- Perps positioning ----------
function VisualPerps() {
  const rows = [[0, 0.15], [0, 0.35], [0, 0.6], [0, 0.25], [1, 0], [0.7, 0], [0.45, 0], [0.9, 0], [0.3, 0]];
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-2.5 px-6">
      <div className="flex items-center gap-2.5">
        <img src={`${BASE}brand/coins/sol.png`} alt="" className="size-8 rounded-full" />
        <div><div className="text-[13px] font-medium text-fg">SOL-PERP</div><div className="num text-[11px] text-fg-3">$60.67 · $6.8M liquidated 24h</div></div>
        <span className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#ff8a3d] px-2 py-1 text-[10.5px] font-semibold text-[#1a0d03]"><img src={logo("phoenix")} alt="" className="size-3.5 rounded-[3px]" />Trade<ArrowUpRight className="size-3" /></span>
      </div>
      <div className="space-y-[3px]">
        {rows.map(([l, s], i) => (
          <div key={i} className={`grid h-[9px] grid-cols-2 items-center ${i === 4 ? "rounded-sm bg-accent/10" : ""}`}>
            <div className="flex justify-end pr-px"><div className="h-[6px] rounded-l-sm bg-yes/75" style={{ width: `${l * 100}%` }} /></div>
            <div className="flex pl-px"><div className="h-[6px] rounded-r-sm bg-no/75" style={{ width: `${s * 100}%` }} /></div>
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-fg-3"><span className="text-yes/80">longs wiped out below</span><span className="text-no/80">shorts above</span></div>
    </div>
  );
}

// ---------- Market deep-dive: the flow map ----------
function VisualFlow() {
  const nodes = Array.from({ length: 22 }, (_, i) => { const right = i < 14; const a = (right ? -70 + (i / 13) * 140 : 110 + ((i - 14) / 7) * 140) * (Math.PI / 180); const r = right ? 88 + (i % 3) * 14 : 70 + (i % 2) * 12;
    return { x: 150 + Math.cos(a) * r * 1.35, y: 110 + Math.sin(a) * r * 0.8, yes: i % 3 !== 1, size: 5 + ((i * 7) % 6), top: i % 5 === 0 }; });
  return (
    <div className="absolute inset-0">
      <svg viewBox="0 0 300 220" className="h-full w-full" aria-hidden>
        {nodes.map((n, i) => <path key={i} d={`M150,110 Q${(150 + n.x) / 2},${n.y + (i % 2 ? 12 : -12)} ${n.x},${n.y}`} fill="none" stroke={n.yes ? "var(--yes)" : "var(--no)"} strokeOpacity={0.35} strokeWidth={0.9} />)}
        {nodes.map((n, i) => <g key={i}><circle cx={n.x} cy={n.y} r={n.size} fill="#1b2230" stroke={n.yes ? "var(--yes)" : "var(--no)"} strokeOpacity={0.7} />{n.top && <circle cx={n.x + n.size * 0.7} cy={n.y - n.size * 0.7} r={2} fill="var(--accent)" />}</g>)}
        <circle cx={150} cy={110} r={21} fill="#0c1219" stroke="var(--accent)" strokeWidth={1.6} />
        <image href={DEMO_IMAGE} x={133} y={93} width={34} height={34} clipPath="circle(17px)" />
      </svg>
    </div>
  );
}

// ---------- Smart money vs crowd ----------
function VisualLines() {
  const sk = [0.38, 0.4, 0.45, 0.44, 0.52, 0.58, 0.61, 0.66, 0.7, 0.71], cr = [0.24, 0.25, 0.23, 0.26, 0.27, 0.26, 0.28, 0.29, 0.28, 0.29];
  const p = (a: number[]) => a.map((v, i) => `${i ? "L" : "M"}${10 + i * 25},${170 - v * 200}`).join(" ");
  return (
    <div className="absolute inset-0 px-4 pt-4">
      <svg viewBox="0 0 250 180" className="h-full w-full" aria-hidden>
        {[0.25, 0.5, 0.75].map((v) => <line key={v} x1={10} x2={240} y1={170 - v * 200} y2={170 - v * 200} stroke="var(--line)" strokeDasharray="2 5" />)}
        <path d={`${p(sk)} L235,${170 - cr[9]! * 200} ${cr.map((v, i) => `L${10 + (9 - i) * 25},${170 - cr[9 - i]! * 200}`).join(" ")} Z`} fill="var(--accent)" fillOpacity={0.08} />
        <path d={p(cr)} fill="none" stroke="var(--fg-2)" strokeWidth={1.6} /><path d={p(sk)} fill="none" stroke="var(--accent)" strokeWidth={2.2} />
        <text x={236} y={170 - 0.71 * 200 - 6} textAnchor="end" className="fill-accent text-[10px] font-semibold">skilled 71%</text>
        <text x={236} y={170 - 0.29 * 200 + 14} textAnchor="end" className="fill-fg-3 text-[10px]">crowd 29%</text>
      </svg>
    </div>
  );
}

// ---------- Settlement Watch ----------
function VisualSettlement() {
  const rows: Array<[string, string, "ok" | "wait" | "warn"]> = [["Fed decision, December", "Source matches rules", "ok"], ["SOL above $300 Friday", "Oracle window 4h 12m", "wait"], ["Jaguars vs. Bears O/U", "Feed delayed 9 min", "warn"]];
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-2 px-6">
      {rows.map(([t, s, st]) => (
        <div key={t} className="flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-[#0c1219]/90 px-3 py-2.5">
          <span className={`grid size-6 place-items-center rounded-full ${st === "ok" ? "bg-good/15 text-good" : st === "warn" ? "bg-heat-2/15 text-heat-2" : "bg-white/[0.06] text-fg-3"}`}>{st === "ok" ? "✓" : st === "warn" ? "!" : "…"}</span>
          <div className="min-w-0 flex-1"><div className="truncate text-[12.5px] text-fg">{t}</div><div className="text-[10.5px] text-fg-3">{s}</div></div>
          <span className="text-[10px] text-fg-3">Chainlink</span>
        </div>
      ))}
    </div>
  );
}

export function Tools() {
  const scroller = useRef<HTMLDivElement>(null);
  const by = (d: number) => scroller.current?.scrollBy({ left: d * 420, behavior: "smooth" });
  const WIDE = "w-[560px] max-w-[85vw]", STD = "w-[380px] max-w-[85vw]";
  return (
    <section id="tools" className="py-24">
      <div className="mx-auto max-w-[1240px] px-8">
        <SectionHead small eyebrow="Tools" title="A tool for every question."
          sub="Who is moving this market? Is this wallet any good? Who funded it? Where are the liquidations? Every answer sits one click from the signal that raised it."
          right={<div className="flex gap-2">{([[-1, ArrowLeft, "Previous"], [1, ArrowRight, "Next"]] as const).map(([d, I, label]) => (
            <button key={label} onClick={() => by(d)} aria-label={label} className="grid size-10 place-items-center rounded-full border border-white/10 bg-surface/60 text-fg-2 transition hover:border-accent/40 hover:text-accent"><I className="size-4" aria-hidden /></button>
          ))}</div>} />
      </div>
      <div ref={scroller} className="flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth pb-6 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ paddingInline: "max(2rem, calc((100vw - 1240px) / 2 + 2rem))", scrollPaddingInline: "max(2rem, calc((100vw - 1240px) / 2 + 2rem))" }}>
        <Card className={WIDE} icon={Radio} title="Live signals" line="Informed-looking flow across prediction markets and perps, in plain English, with a button to act on World or Phoenix."><VisualSignals /></Card>
        <Card className={STD} icon={Bell} title="Alerts" line="Signals, wallets and positions you follow, pushed to Telegram, Discord or a webhook." soon><VisualAlerts /></Card>
        <Card className={STD} icon={Fingerprint} title="Wallet intelligence" line="Skill, edge, PnL and style for every wallet, and where its money came from."><VisualWallet /></Card>
        <Card className={WIDE} icon={Layers} title="Market deep-dive" line="Every wallet positioned on a market, sized by money, with the skilled and the linked ringed."><VisualFlow /></Card>
        <Card className={STD} icon={Zap} title="Perps positioning" line="Who is long, who is short, and where leverage gets wiped out, by trader skill."><VisualPerps /></Card>
        <Card className={STD} icon={GitBranch} title="Linked wallets" line="Funding families and wallets that move together, even when they look unrelated."><VisualLinked /></Card>
        <Card className={STD} icon={LineChart} title="Smart money vs the crowd" line="Where skilled wallets' money implies a different price than the market shows."><VisualLines /></Card>
        <Card className={STD} icon={ShieldCheck} title="Settlement Watch" line="Resolution sources and oracle windows, checked before they bite." soon><VisualSettlement /></Card>
      </div>
    </section>
  );
}
