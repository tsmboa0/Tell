// Portfolio: the signed-in user's own wallets, read exactly the way Tell reads any searched wallet. Needs a connected
// wallet; EVM sign-ins are shown through their Polymarket proxy wallet, where Polymarket trades actually happen.
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, Briefcase, ChartLine, Layers, Wallet } from "lucide-react";
import { useState } from "react";
import { Glyph } from "../components/Addr";
import { Skeleton } from "../components/ui";
import { WalletPage } from "../intel/WalletIntel";
import { get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { short } from "../lib/format";

interface PortfolioWallet { chain: "Solana" | "Polygon"; address: string; connected: string; via: "direct" | "polymarket-proxy"; name: string | null }

/** A blurred glimpse of a portfolio, so the gate shows what's behind it. Decorative only. */
function PortfolioGlimpse() {
  const pts = [2, 3, 3, 5, 4, 6, 8, 9, 12, 17, 22, 24, 25, 27];
  const d = pts.map((v, i) => `${i ? "L" : "M"}${(i / (pts.length - 1)) * 600},${120 - v * 4}`).join(" ");
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 select-none space-y-4 p-6 opacity-90 blur-[6px]">
      <div className="flex items-center gap-5 rounded-2xl border border-white/[0.06] bg-surface p-6">
        <span className="size-16 rounded-full bg-gradient-to-br from-accent/40 to-surface-3" />
        <div className="space-y-2"><div className="h-5 w-52 rounded bg-white/15" /><div className="num text-[30px] font-semibold text-good">+$44,612</div></div>
        <div className="ml-auto flex gap-2">{[0, 1, 2].map((k) => <span key={k} className="h-8 w-24 rounded-full bg-white/[0.06]" />)}</div>
      </div>
      <div className="grid grid-cols-5 gap-3 rounded-2xl border border-white/[0.06] bg-surface p-5">{[0, 1, 2, 3, 4].map((k) => <div key={k} className="space-y-2 text-center"><span className="mx-auto block size-10 rounded-full border border-accent/40" /><div className="mx-auto h-3 w-16 rounded bg-white/10" /></div>)}</div>
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2 h-[260px] rounded-2xl border border-white/[0.06] bg-surface p-5">
          <svg viewBox="0 0 600 130" className="h-full w-full"><path d={`${d} L600,130 L0,130 Z`} fill="var(--good)" fillOpacity={0.15} /><path d={d} fill="none" stroke="var(--good)" strokeWidth={3} /></svg>
        </div>
        <div className="h-[260px] space-y-3 rounded-2xl border border-white/[0.06] bg-surface p-5">{[0, 1, 2, 3, 4].map((k) => <div key={k} className="h-9 rounded-lg bg-white/[0.05]" />)}</div>
      </div>
    </div>
  );
}

function Gate({ title, body }: { title: string; body: string }) {
  const openSignIn = useAuth((s) => s.openSignIn);
  const BASE = import.meta.env.BASE_URL;
  const points: Array<[typeof ChartLine, string, string]> = [
    [ChartLine, "PnL and skill", "Lifetime PnL, win rate, edge and where you rank"],
    [Layers, "Every position", "World, Polymarket and perps, open and finished"],
    [AlertTriangle, "Liquidation levels", "How far each perp position is from being wiped out"],
  ];
  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/[0.06] bg-bg" style={{ minHeight: "calc(100vh - 160px)" }}>
      <PortfolioGlimpse />
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(11,15,20,0.25),rgba(11,15,20,0.78)_75%)]" />
      <div className="relative flex items-center justify-center px-6 py-16" style={{ minHeight: "calc(100vh - 160px)" }}>
        <div className="w-full max-w-[400px] rounded-2xl border border-white/[0.09] bg-[#0c1219]/80 p-6 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95),0_0_0_1px_rgba(45,212,191,0.06)] backdrop-blur-xl">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-fg-3"><Briefcase className="size-3.5 text-accent" />Portfolio</div>
          <h1 className="mt-2 font-display text-[21px] font-semibold leading-tight tracking-tight text-fg">{title}</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-fg-3">{body}</p>
          <ul className="mt-5 space-y-3">
            {points.map(([Icon, head, text]) => (
              <li key={head} className="flex gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-accent"><Icon className="size-4" strokeWidth={1.8} /></span>
                <span><span className="block text-[13px] font-medium text-fg">{head}</span><span className="block text-[12px] leading-snug text-fg-3">{text}</span></span>
              </li>
            ))}
          </ul>
          <button onClick={() => openSignIn("/portfolio")} className="mt-6 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[13.5px] font-medium text-bg shadow-[0_10px_30px_-12px_rgba(45,212,191,0.7)] transition hover:brightness-110">
            <Wallet className="size-4" />Connect a wallet
          </button>
          <div className="mt-3 flex items-center justify-center gap-2 text-[11px] text-fg-3">
            <span className="flex">{["phantom", "solflare", "metamask"].map((w, k) => <img key={w} src={`${BASE}brand/wallets/${w}.png`} alt="" className={`size-5 rounded-md ring-2 ring-[#0c1219] ${k ? "-ml-1.5" : ""}`} />)}</span>
            Solana or EVM · read-only, signing only proves it's yours
          </div>
        </div>
      </div>
    </div>
  );
}

const SAMPLE_WALLET = "0xaa9f65acf563e0c257b5ba92e6d52301311f0df3";

export default function Portfolio() {
  const user = useAuth((s) => s.user); const ready = useAuth((s) => s.ready);
  const q = useQuery({ queryKey: ["portfolio", user?.id ?? null], enabled: !!user, queryFn: () => get<{ wallets: PortfolioWallet[] }>("/me/portfolio") });
  const [sel, setSel] = useState<string | null>(null);
  if (!ready || (user && q.isLoading)) return <div className="space-y-5"><Skeleton className="h-14 rounded-2xl" /><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-[480px] rounded-2xl" /></div>;
  if (!user) return <WalletPage address={SAMPLE_WALLET} />;   // the guard shows this blurred behind its sign-in pill
  const wallets = q.data?.wallets ?? [];
  if (!wallets.length) return <Gate title="Add a wallet" body="You're signed in without one. Connect a Solana or EVM wallet to see it here." />;
  const active = wallets.find((w) => w.address === sel) ?? wallets[0]!;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-2">
          <div className="text-[10px] font-medium uppercase tracking-[0.2em] text-fg-3">Portfolio</div>
          <div className="font-display text-[20px] leading-tight tracking-[-0.02em] text-fg">Your wallets</div>
        </div>
        <div role="tablist" className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.07] bg-surface p-1">
          {wallets.map((w) => {
            const on = w.address === active.address;
            return (
              <button key={w.address} role="tab" aria-selected={on} onClick={() => setSel(w.address)}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-[12.5px] transition ${on ? "bg-accent/15 text-accent ring-1 ring-accent/40" : "text-fg-2 hover:bg-white/[0.04] hover:text-fg"}`}>
                <Glyph address={w.address} size={18} />
                <span className="num">{w.name ?? short(w.address, 4)}</span>
                <span className={`rounded px-1 text-[9.5px] uppercase tracking-[0.1em] ${on ? "bg-accent/15" : "bg-white/[0.05] text-fg-3"}`}>{w.chain}</span>
              </button>
            );
          })}
        </div>
        {active.via === "polymarket-proxy" && (
          <span className="text-[11.5px] text-fg-3">Signed in as <span className="num text-fg-2">{short(active.connected, 4)}</span>; Polymarket trades from its proxy wallet, shown here.</span>
        )}
        <a href="#" onClick={(e) => { e.preventDefault(); useAuth.getState().openSignIn("/portfolio"); }} className="ml-auto inline-flex items-center gap-1 text-[12px] text-fg-3 hover:text-accent">Connect another wallet <ArrowUpRight className="size-3" /></a>
      </div>
      <WalletPage key={active.address} address={active.address} />
    </div>
  );
}
