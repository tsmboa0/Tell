// Public landing page. Hero: the live tape of real trades (TapeField), the one line that matters, and the depth numbers.
import { BetaBanner } from "../components/BetaBanner";
import { useQuery } from "@tanstack/react-query";
import { Check, Languages, Search } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Logo } from "../components/Layout";
import { get } from "../lib/api";
import { useAuth, useRequireAuth } from "../lib/auth";
import { AccountMenu } from "../components/AccountMenu";
import { SignInModal } from "../components/SignInModal";
import { int } from "../lib/format";
import { Api } from "./sections/Api";
import { Models } from "./sections/Models";
import { Closing, Receipts } from "./sections/Receipts";
import { Tools } from "./sections/Tools";
import { HeroSearch, type Trending } from "./HeroSearch";
import { type HeroTrade, TapeField } from "./TapeField";

interface HomeData {
  stats: { wallets_tracked: number; trades_indexed: number; transactions_scanned: number; markets: number; wallets_scored: number; signals_on_chain: number; ledger_batches: number; venues_live: number };
  trades: HeroTrade[];
  signals: Array<{ id: string; type: string; market_id: string; sentence: string }>;
  trending: Trending;
}

const BASE = import.meta.env.BASE_URL;
// the demo renders the real market page (d3, canvas): load it on its own so the hero stays light
const Demo = lazy(() => import("./sections/Demo"));
const DemoSection = () => <Suspense fallback={<div className="h-[760px]" />}><Demo /></Suspense>;

function LanguageMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Language" className="grid size-8 place-items-center rounded-md text-fg-3 transition hover:bg-surface-2 hover:text-fg">
        <Languages className="size-4" aria-hidden />
      </button>
      {open && (
        <ul className="absolute right-0 top-10 z-40 w-44 rounded-lg border border-line-2 bg-surface p-1 text-[13px] shadow-2xl" role="menu">
          {[["English", true], ["Español", false], ["Português", false], ["中文", false], ["日本語", false]].map(([l, on]) => (
            <li key={l as string}><button role="menuitem" disabled={!on} onClick={() => setOpen(false)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left ${on ? "text-fg hover:bg-surface-2" : "cursor-default text-fg-3"}`}>
              {l as string}{on ? <Check className="size-3.5 text-accent" aria-hidden /> : <span className="text-[10px] uppercase tracking-wider">soon</span>}
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Nav() {
  return (
    <header className="absolute inset-x-0 top-0 z-30">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-8 px-8 text-[13.5px]">
        <Link to="/" className="rounded-md"><Logo /></Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          {[["Product", "#product"], ["Signals", "/signals"], ["Portfolio", "/portfolio"], ["Ledger", "/ledger"], ["API", "#api"], ["Methodology", "#methodology"]].map(([label, to]) =>
            to!.startsWith("#")
              ? <a key={label} href={to} className="rounded-md px-3 py-2 text-fg-3 transition-colors hover:text-fg">{label}</a>
              : <Link key={label} to={to!} className="rounded-md px-3 py-2 text-fg-3 transition-colors hover:text-fg">{label}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => window.dispatchEvent(new Event("tell:focus-search"))}
            className="mr-1 flex h-8 w-[260px] items-center gap-2 rounded-md border border-line-2/80 bg-surface/50 px-2.5 text-[12.5px] text-fg-3 backdrop-blur transition hover:border-fg-3 hover:text-fg-2">
            <Search className="size-3.5" aria-hidden /><span className="flex-1 text-left">Search markets, perps, wallets</span>
            <kbd className="rounded border border-line-2 px-1 font-mono text-[10px] leading-4">/</kbd>
          </button>
          <LanguageMenu />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

function Source({ name, src, children }: { name: string; src?: string; children?: React.ReactNode }) {
  return (
    <span className="group inline-flex items-center gap-2 opacity-90 transition duration-300 hover:opacity-100" title={name}>
      {src ? <img src={`${BASE}brand/sources/${src}`} alt="" className="size-[22px] rounded-[6px] object-contain" /> : children}
      <span className="text-[14px] text-fg-2 transition-colors group-hover:text-fg">{name}</span>
    </span>
  );
}

function SolanaMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-[22px]" aria-hidden>
      <defs><linearGradient id="sol" x1="0" x2="1" y1="1" y2="0"><stop offset="0" stopColor="#9945FF" /><stop offset="1" stopColor="#14F195" /></linearGradient></defs>
      <path fill="url(#sol)" d="m23.8764 18.0313-3.962 4.1393a.9201.9201 0 0 1-.306.2106.9407.9407 0 0 1-.367.0742H.4599a.4689.4689 0 0 1-.2522-.0733.4513.4513 0 0 1-.1696-.1962.4375.4375 0 0 1-.0314-.2545.4438.4438 0 0 1 .117-.2298l3.9649-4.1393a.92.92 0 0 1 .3052-.2102.9407.9407 0 0 1 .3658-.0746H23.54a.4692.4692 0 0 1 .2523.0734.4531.4531 0 0 1 .1697.196.438.438 0 0 1 .0313.2547.4442.4442 0 0 1-.1169.2297zm-3.962-8.3355a.9202.9202 0 0 0-.306-.2106.941.941 0 0 0-.367-.0742H.4599a.4687.4687 0 0 0-.2522.0734.4513.4513 0 0 0-.1696.1961.4376.4376 0 0 0-.0314.2546.444.444 0 0 0 .117.2297l3.9649 4.1394a.9204.9204 0 0 0 .3052.2102c.1154.049.24.0744.3658.0746H23.54a.469.469 0 0 0 .2523-.0734.453.453 0 0 0 .1697-.1961.4382.4382 0 0 0 .0313-.2546.4444.4444 0 0 0-.1169-.2297zM.46 6.7225h18.7815a.9411.9411 0 0 0 .367-.0742.9202.9202 0 0 0 .306-.2106l3.962-4.1394a.4442.4442 0 0 0 .117-.2297.4378.4378 0 0 0-.0314-.2546.453.453 0 0 0-.1697-.196.469.469 0 0 0-.2523-.0734H4.7596a.941.941 0 0 0-.3658.0745.9203.9203 0 0 0-.3052.2102L.1246 5.9687a.4438.4438 0 0 0-.1169.2295.4375.4375 0 0 0 .0312.2544.4512.4512 0 0 0 .1692.196.4689.4689 0 0 0 .2518.0739z" />
    </svg>
  );
}

function Stats({ stats }: { stats: HomeData["stats"] | undefined }) {
  const items: Array<[number | undefined, string]> = [
    [stats?.wallets_tracked, "wallets tracked"], [stats?.trades_indexed, "trades indexed"],
    [stats?.markets, "markets"], [stats?.signals_on_chain, "signals on-chain"],
  ];
  return (
    <dl className="flex w-max max-w-[92vw] flex-wrap items-center justify-center gap-x-4 gap-y-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-fg-3">
      {items.map(([v, label], i) => (
        <div key={label} className="flex items-center gap-4">
          {i > 0 && <span aria-hidden className="h-3 w-px bg-line-2" />}
          <div className="flex items-baseline gap-1.5"><dd className="text-fg-2">{v == null ? "·" : `${int(v)}${v >= 1000 ? "+" : ""}`}</dd><dt>{label}</dt></div>
        </div>
      ))}
    </dl>
  );
}

const HOME_KEY = "tell-home-v1";
function savedHome(): HomeData | undefined {
  try { const s = localStorage.getItem(HOME_KEY); return s ? (JSON.parse(s) as HomeData) : undefined; } catch { return undefined; }
}
async function loadHome(): Promise<HomeData> {
  const d = await get<HomeData>("/home");
  try { localStorage.setItem(HOME_KEY, JSON.stringify(d)); } catch { /* storage full or blocked */ }
  return d;
}

function Hero() {
  // the moving tape must arrive with the page: draw the last tape this browser saw at once (index.html has already
  // started fetching a fresh one in parallel with the app's code), then swap in the fresh one
  const { data } = useQuery({ queryKey: ["home"], queryFn: loadHome, initialData: savedHome, initialDataUpdatedAt: 0, refetchInterval: 120_000, staleTime: 110_000 });
  const text = useRef<HTMLDivElement>(null);
  const requireAuth = useRequireAuth();
  return (
    <section className="relative flex min-h-[600px] flex-col overflow-hidden" style={{ height: "min(calc(100dvh - var(--beta-h, 0px)), 980px)" }}>
      {data && <TapeField trades={data.trades} headline={text} onOpen={() => requireAuth("/signals")} />}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,var(--bg)_0%,color-mix(in_oklab,var(--bg)_72%,transparent)_30%,transparent_62%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-bg to-transparent" />
      <Nav />
      {/* top-anchored flow: headline, value line, stats, search; spacing scales with the viewport height */}
      {/* centred between the nav (64px) and the logo band when there's room; on short screens auto margins collapse to 0
          and the card runs on under the band */}
      <div className="pointer-events-none relative z-10 flex flex-1 flex-col items-center px-8" style={{ paddingTop: "calc(64px + clamp(30px, 10vh, 64px))", paddingBottom: 96 /* logo band minus the card's near-invisible faded tail, so the visible block is centred */ }}>
        <div ref={text} className="pointer-events-auto my-auto flex w-full max-w-[880px] flex-col items-center text-center">
          <h1 className="whitespace-nowrap font-display text-[clamp(38px,4vw,58px)] font-normal leading-[1.05] tracking-[-0.035em] text-fg">
            Every market has a <span className="text-accent">tell.</span>
          </h1>
          <p className="mt-4 max-w-[700px] text-balance text-[16px] leading-[1.6] text-fg-2">
            Tell shows you which wallets know before the market does, flags informed trades, explains them, and proves every call onchain.
          </p>
          <div className="mt-9"><Stats stats={data?.stats} /></div>
          <div className="mt-7 w-full"><HeroSearch trending={data?.trending} /></div>
        </div>
      </div>
      {/* logo band: its own layer at the bottom of the viewport; the search card dissolves into it */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-bg from-55% via-bg/90 to-transparent px-8 pb-6 pt-16">
        <div className="mx-auto flex max-w-[1080px] flex-col items-center gap-4">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-fg-3">Built on</span>
          <div className="pointer-events-auto flex w-full flex-wrap items-center justify-between gap-x-7 gap-y-3 px-2">
            <Source name="Solana"><SolanaMark /></Source>
            <Source name="World" src="world.png" />
            <Source name="Polymarket" src="polymarket.png" />
            <Source name="Kalshi"><span className="grid size-[22px] place-items-center rounded-[6px] bg-[#00d395] text-[12px] font-bold text-black">K</span></Source>
            <Source name="Jupiter" src="jupiter.png" />
            <Source name="Phoenix" src="phoenix.png" />
            <Source name="Velocity" src="velocity.png" />
            <Source name="CoinGecko" src="coingecko.png" />
          </div>
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const openSignIn = useAuth((a) => a.openSignIn);
  useEffect(() => { if (new URLSearchParams(window.location.search).has("signin")) openSignIn(null); }, [openSignIn]);   // shareable sign-in links
  // deep links like /tell/#api: the browser tries to scroll before the sections exist, so do it once they do
  useEffect(() => { const id = window.location.hash.slice(1); if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView(), 60); }, []);
  // ?preview=<section> renders one section alone (design review and screenshots)
  const preview = new URLSearchParams(window.location.search).get("preview");
  const SECTIONS: Record<string, () => React.ReactNode> = { tour: () => <DemoSection />, demo: () => <DemoSection />, tools: () => <Tools />, models: () => <Models />, api: () => <Api />, ledger: () => <><Receipts /><Closing /></> };
  if (preview && SECTIONS[preview]) return <div className="min-h-dvh bg-bg">{SECTIONS[preview]!()}<SignInModal /></div>;
  return (
    <div className="min-h-dvh bg-bg">
      <BetaBanner />
      <Hero />
      <SignInModal />
      <DemoSection />
      <Tools />
      <Models />
      <Api />
      <Receipts />
      <Closing />
    </div>
  );
}
