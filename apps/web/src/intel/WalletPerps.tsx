// The wallet page's Perps tab: open positions with their liquidation levels, post-mortems of its biggest finished
// trades, its perps PnL, a per-market breakdown and its latest trades. Jupiter publishes leverage per position, so
// liquidation levels are estimated there; Phoenix and Velocity show as flow.
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, Flame, Gauge as GaugeIcon, Layers, ScanSearch, Skull, Fingerprint, XCircle } from "lucide-react";
import { Empty } from "../components/ui";
import { ago, int, usd } from "../lib/format";
import { Gauge, PhoenixButton, RemoteImg } from "./bits";
import { usePerpVenues } from "./perpVenues";
import { PnlCurve } from "./IntelCharts";
import { FakeLines, FakeRows, LockedPanel, Panel, signedUsd, topText } from "./MarketIntel";
import { fmtPx, LiqRuler, RISK } from "./PerpCharts";
import type { ReadStep } from "./ReadPipeline";

const BASE = import.meta.env.BASE_URL;
const preview = () => new URLSearchParams(window.location.search).get("preview");
export const VENUE: Record<string, string> = { polymarket: "Polymarket", world: "World", perps: "Perps", jupiter: "Jupiter", phoenix: "Phoenix", velocity: "Velocity" };
const COIN: Record<string, string> = {   // hosted with the app: no hotlinking
  SOL: `${BASE}brand/coins/sol.png`, BTC: `${BASE}brand/coins/btc.png`, ETH: `${BASE}brand/coins/eth.png`,
};
export const coinImg = (market: string) => COIN[market.replace(/-PERP$/, "")] ?? null;
export const base = (market: string) => market.replace(/-PERP$/, "");

export function CoinIcon({ market, className = "size-7" }: { market: string; className?: string }) {
  return <RemoteImg src={coinImg(market)} alt={base(market)} className={`${className} shrink-0 rounded-full`}
    fallback={<span className={`${className} grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent/30 to-surface-3 text-[9.5px] font-semibold text-fg`}>{base(market).slice(0, 4)}</span>} />;
}
export function SidePill({ side }: { side: "long" | "short" }) {
  return <span className={`inline-flex h-5 items-center rounded-md px-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${side === "long" ? "bg-yes/12 text-yes" : "bg-no/12 text-no"}`}>{side}</span>;
}

export interface PerpPos {
  account: string; wallet: string | null; market: string; side: "long" | "short"; opened: number; open: number; entry: number | null; exit: number | null; leverage: number | null;
  liq_price: number | null; liq_distance: number | null; risk: "high" | "medium" | "low" | null; pnl: number; upnl: number; liquidated: boolean; opened_at: string | null; last_at: string | null; trades: number;
}
export interface WalletPerps {
  address: string; skill: { pct: number; pnl: number; closes: number; win_rate: number | null; liquidations: number } | null;
  totals: { volume: number; pnl: number; trades: number; liquidations: number; open_size: number; upnl: number };
  open: PerpPos[]; postmortems: Array<PerpPos & { held_hours: number | null; moved: number | null; sentence: string }>; pnl_series: Array<{ d: string; pnl: number }>;
  markets: Array<{ venue: string; market: string; trades: number; volume: number; pnl: number; closes: number; win_rate: number | null; liquidations: number; net: number; last: string | null; price: number | null }>;
  recent: Array<{ t: string; venue: string; market: string; kind: string; side: "long" | "short"; usd: number; price: number; leverage: number | null; pnl: number | null }>;
}

export function useWalletPerps(address: string, enabled: boolean) {
  return useQuery({
    queryKey: ["wallet-perps", address], enabled, staleTime: 60_000,
    queryFn: async (): Promise<WalletPerps> => {
      const r = await fetch(`${BASE}api/intel/wallet-perps/${address}${preview() ? `?preview=${preview()}` : ""}`, { credentials: "same-origin" });
      if (!r.ok) throw new Error(`Couldn't load perps (${r.status})`);
      return r.json();
    },
  });
}

const pct = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const held = (h: number | null) => (h == null ? "–" : h < 1 ? `${Math.max(1, Math.round(h * 60))}m` : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`);
const KIND: Record<string, string> = { increase: "Open / add", decrease: "Reduce / close", liquidation: "Liquidated", fill: "Fill" };

/** The Perps Read's five steps and its one-line verdict. */
export function perpsRead(p: WalletPerps | undefined): { steps: ReadStep[]; sentence: string } {
  const sk = p?.skill; const t = p?.totals; const top = p?.markets.slice().sort((a, b) => b.volume - a.volume)[0];
  const highRisk = p?.open.filter((x) => x.risk === "high").length ?? 0;
  const steps: ReadStep[] = [
    { icon: ScanSearch, title: "Trades", value: t?.trades ?? 0, fmt: (v) => int(v), sub: t ? `${usd(t.volume)} · ${p!.markets.length} market${p!.markets.length === 1 ? "" : "s"}` : "", open: !!p },
    { icon: CheckCircle2, title: "Closed", value: sk?.closes ?? 0, fmt: (v) => int(v), sub: sk?.win_rate != null ? `${pct(sk.win_rate)} in profit` : "closing trades", open: !!p },
    { icon: Fingerprint, title: "Skill", value: 1, fmt: () => (sk ? topText(sk.pct) : "–"), sub: sk ? `${signedUsd(sk.pnl)} realized` : "needs 10 closes", open: !!p },
    { icon: Skull, title: "Liquidated", value: t?.liquidations ?? 0, fmt: (v) => int(v), sub: "times", open: !!p },
    { icon: Layers, title: "Open", value: t?.open_size ?? 0, fmt: (v) => usd(v), sub: p ? `${p.open.length} position${p.open.length === 1 ? "" : "s"}${highRisk ? ` · ${highRisk} near liq.` : ""}` : "", open: !!p },
  ];
  const bits: string[] = [];
  if (sk) bits.push(sk.pct >= 0.9 ? `A ${topText(sk.pct)} perps trader by PnL per dollar` : sk.pct >= 0.75 ? "A skilled perps trader" : "An average-or-below perps trader");
  if (sk?.win_rate != null) bits.push(`${pct(sk.win_rate)} of ${int(sk.closes)} closes in profit`);
  if (t?.liquidations) bits.push(`liquidated ${t.liquidations} time${t.liquidations === 1 ? "" : "s"}`);
  if (top && t?.volume) bits.push(`mostly ${top.market} (${pct(top.volume / t.volume)} of volume)`);
  return { steps, sentence: bits.length ? `${bits.join("; ")}.` : "Not enough closed perps trades to score yet." };
}

export function PerpsReadResult({ p, ease }: { p: WalletPerps; ease: number }) {
  const sk = p.skill;
  return (
    <div className="flex items-center gap-3">
      <Gauge score={Math.round((sk ? sk.pct * 100 : 0) * ease)} size={64} muted={!sk || sk.pct < 0.75} />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-fg-3">Perps skill</div>
        <div className="mt-0.5 truncate text-[14px] font-semibold text-fg">{!sk ? "Not scored yet" : sk.pct >= 0.9 ? `Top ${Math.max(1, Math.round((1 - sk.pct) * 100))}% trader` : sk.pct >= 0.75 ? "Skilled trader" : "Average or below"}</div>
        <span className={`num mt-1 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${p.totals.pnl >= 0 ? "bg-good/10 text-good ring-good/30" : "bg-crit/10 text-crit ring-crit/30"}`}>{signedUsd(p.totals.pnl)} realized</span>
      </div>
    </div>
  );
}

function OpenCard({ p, mark, venues }: { p: PerpPos; mark: number | null; venues: string[] | undefined }) {
  const r = p.risk ? RISK[p.risk] : null;
  return (
    <div className={`rounded-xl border bg-white/[0.02] p-4 ${p.risk === "high" ? "border-crit/30 shadow-[0_0_30px_-18px_rgba(255,107,120,0.8)]" : "border-white/[0.06]"}`}>
      <div className="flex items-center gap-2.5">
        <CoinIcon market={p.market} className="size-8" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5"><span className="text-[13.5px] font-semibold text-fg">{p.market}</span><SidePill side={p.side} />
            {p.leverage && <span className="num rounded-md bg-white/[0.05] px-1.5 text-[10.5px] font-semibold text-fg-2">{p.leverage.toFixed(1)}x</span>}</div>
          <div className="text-[10.5px] text-fg-3">Jupiter · opened {p.opened_at ? ago(p.opened_at) : "–"}</div>
        </div>
        <PhoenixButton market={p.market} venues={venues} size="xs" />
        {r && <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${r.cls}`}>{p.risk === "high" && <AlertTriangle className="size-3" />}{r.label}</span>}
      </div>
      <div className="mt-3.5 grid grid-cols-5 gap-2">
        {([["Size", usd(p.open), ""], ["Entry", fmtPx(p.entry), ""], ["Mark", fmtPx(mark), ""], ["Liq. price", fmtPx(p.liq_price), "text-crit"], ["uPnL", signedUsd(p.upnl), p.upnl >= 0 ? "text-good" : "text-crit"]] as Array<[string, string, string]>).map(([k, v, tone]) => (
          <div key={k} className="min-w-0"><div className="text-[9.5px] uppercase tracking-[0.12em] text-fg-3">{k}</div><div className={`num mt-0.5 truncate text-[12.5px] font-semibold text-fg ${tone}`}>{v}</div></div>
        ))}
      </div>
      <div className="mt-3.5"><LiqRuler side={p.side} entry={p.entry} liq={p.liq_price} price={mark} /></div>
    </div>
  );
}

function PostMortem({ p }: { p: WalletPerps["postmortems"][number] }) {
  const tone = p.liquidated ? "crit" : p.pnl >= 0 ? "good" : "crit";
  return (
    <div className="flex flex-col rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
      <div className="flex items-center gap-2">
        <CoinIcon market={p.market} className="size-6" /><span className="whitespace-nowrap text-[12.5px] font-semibold text-fg">{base(p.market)}</span><SidePill side={p.side} />
        {p.leverage && <span className="num text-[10.5px] text-fg-3">{p.leverage.toFixed(1)}x</span>}
        <span className={`ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ring-1 ${p.liquidated ? "bg-crit/12 text-crit ring-crit/35" : p.pnl >= 0 ? "bg-good/10 text-good ring-good/30" : "bg-crit/10 text-crit ring-crit/30"}`}>
          {p.liquidated ? <><Flame className="size-3" />Liquidated</> : p.pnl >= 0 ? <><CheckCircle2 className="size-3" />Won</> : <><XCircle className="size-3" />Lost</>}</span>
      </div>
      <div className={`num mt-3 text-[22px] font-semibold leading-none tracking-tight ${tone === "good" ? "text-good" : "text-crit"}`}>{signedUsd(p.pnl)}</div>
      <p className="mt-2 flex-1 text-[12px] leading-relaxed text-fg-2">{p.sentence}</p>
      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.05] pt-2.5 text-[10.5px]">
        <div><div className="uppercase tracking-[0.12em] text-fg-3">Size</div><div className="num mt-0.5 text-[12px] font-semibold text-fg">{usd(p.opened)}</div></div>
        <div><div className="uppercase tracking-[0.12em] text-fg-3">Price move</div><div className={`num mt-0.5 text-[12px] font-semibold ${p.moved == null ? "text-fg" : (p.side === "long" ? p.moved >= 0 : p.moved <= 0) ? "text-good" : "text-crit"}`}>{p.moved == null ? "–" : `${p.moved >= 0 ? "+" : ""}${(p.moved * 100).toFixed(1)}%`}</div></div>
        <div><div className="uppercase tracking-[0.12em] text-fg-3">Held</div><div className="num mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-fg"><Clock className="size-3 text-fg-3" />{held(p.held_hours)}</div></div>
      </div>
    </div>
  );
}

/** Everything under the Perps tab. */
export function WalletPerpsTab({ q, chain, locked }: { q: ReturnType<typeof useWalletPerps>; chain: string; locked: boolean }) {
  const perpVenues = usePerpVenues();
  if (chain !== "Solana") return <div className="rounded-2xl border border-white/[0.06] bg-surface"><Empty title="Perps live on Solana">This is a Polygon wallet. Search a Solana address to see its Jupiter, Phoenix and Velocity trading.</Empty></div>;
  if (locked) return (
    <div className="space-y-5">
      <LockedPanel title="Open perps positions" kicker="Open perps positions" pill="Sign in to see its positions and liquidation levels"><FakeRows n={4} /></LockedPanel>
      <div className="grid gap-5 lg:grid-cols-2">
        <LockedPanel title="Perps PnL" kicker="Perps PnL" pill="Sign in to see its PnL"><FakeLines /></LockedPanel>
        <LockedPanel title="Post-mortems" kicker="Post-mortems" pill="Sign in to see how its big trades went"><FakeRows n={4} /></LockedPanel>
      </div>
    </div>
  );
  if (q.isLoading) return <div className="grid h-60 place-items-center rounded-2xl border border-white/[0.06] bg-surface"><span className="size-6 animate-spin rounded-full border-2 border-accent/20 border-t-accent" /></div>;
  if (q.error || !q.data) return <div className="rounded-2xl border border-white/[0.06] bg-surface"><Empty title="Couldn't load perps">{(q.error as Error)?.message}</Empty></div>;
  const p = q.data;
  if (!p.markets.length) return <div className="rounded-2xl border border-white/[0.06] bg-surface"><Empty title="No perps trading from this wallet">We index Jupiter Perps, Phoenix and Velocity. Velocity accounts are matched to wallets as owners are resolved.</Empty></div>;
  const mark = new Map(p.markets.map((m) => [m.market, m.price]));
  const venues = perpVenues;
  return (
    <div className="space-y-5">
      <Panel accent kicker="Open perps positions" title={p.open.length ? `${p.open.length} open · ${usd(p.totals.open_size)} · ${signedUsd(p.totals.upnl)} unrealized` : "No open positions"}
        right={<span className="text-[11px] text-fg-3">Liquidation levels estimated from entry and leverage</span>}>
        {!p.open.length ? <p className="text-[12.5px] text-fg-3">Nothing open on Jupiter right now. Phoenix and Velocity positions show in the market breakdown below as net flow.</p> : (
          <div className="grid gap-3 lg:grid-cols-2">{p.open.slice(0, 8).map((x) => <OpenCard key={x.account} p={x} mark={mark.get(x.market) ?? null} venues={venues.get(x.market)} />)}</div>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel kicker="Perps PnL" title={`${signedUsd(p.totals.pnl)} realized`}>{p.pnl_series.length > 1 ? <PnlCurve points={p.pnl_series} /> : <p className="py-10 text-center text-sm text-fg-3">Not enough closed trades to draw yet.</p>}</Panel>
        <Panel kicker="By market" title="Where it trades" pad={false}>
          <div className="grid grid-cols-[minmax(0,1fr)_78px_78px_56px_40px_70px] gap-2 px-6 pb-1 text-[10px] uppercase tracking-[0.12em] text-fg-3"><span>Market</span><span className="text-right">Volume</span><span className="text-right">PnL</span><span className="text-right">Won</span><span className="text-right">Liq</span><span className="text-right">Net flow</span></div>
          <div className="max-h-[300px] overflow-y-auto px-2 pb-3">
            {p.markets.map((m) => (
              <div key={m.venue + m.market} className="grid grid-cols-[minmax(0,1fr)_78px_78px_56px_40px_70px] items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] hover:bg-white/[0.03]">
                <span className="flex min-w-0 items-center gap-2"><CoinIcon market={m.market} className="size-6" /><span className="min-w-0"><span className="block truncate text-fg">{m.market}</span><span className="flex items-center gap-1.5 text-[10.5px] text-fg-3">{VENUE[m.venue] ?? m.venue} · {int(m.trades)} trades<PhoenixButton market={m.market} venues={venues.get(m.market)} size="chip" /></span></span></span>
                <span className="num text-right text-fg">{usd(m.volume)}</span>
                <span className={`num text-right font-semibold ${m.closes ? (m.pnl >= 0 ? "text-good" : "text-crit") : "text-fg-3"}`}>{m.closes ? signedUsd(m.pnl) : "–"}</span>
                <span className="num text-right text-fg-2">{pct(m.win_rate)}</span>
                <span className={`num text-right ${m.liquidations ? "text-crit" : "text-fg-3"}`}>{m.liquidations || "–"}</span>
                <span className={`num whitespace-nowrap text-right ${m.net >= 0 ? "text-yes" : "text-no"}`} title={m.net >= 0 ? "Net buying" : "Net selling"}>{m.net >= 0 ? "+" : "−"}{usd(Math.abs(m.net))}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel kicker="Post-mortems" title="How its biggest trades went" right={<span className="text-[11px] text-fg-3">Finished Jupiter positions, biggest PnL first</span>}>
        {!p.postmortems.length ? <p className="text-[12.5px] text-fg-3">No finished Jupiter positions to explain yet.</p> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{p.postmortems.map((x) => <PostMortem key={x.account} p={x} />)}</div>
        )}
      </Panel>

      <Panel kicker="Recent perps trades" title="Latest trades" pad={false}>
        <div className="grid grid-cols-[110px_minmax(0,1fr)_110px_60px_90px_90px_60px_90px] gap-2 px-6 pb-1 text-[10px] uppercase tracking-[0.12em] text-fg-3"><span>When</span><span>Market</span><span>Action</span><span>Side</span><span className="text-right">Size</span><span className="text-right">Price</span><span className="text-right">Lev.</span><span className="text-right">PnL</span></div>
        <div className="max-h-[340px] overflow-y-auto px-2 pb-3">
          {p.recent.map((r, i) => (
            <div key={i} className="grid grid-cols-[110px_minmax(0,1fr)_110px_60px_90px_90px_60px_90px] items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] hover:bg-white/[0.03]">
              <span className="text-fg-3">{ago(r.t)}</span>
              <span className="truncate text-fg">{r.market} <span className="text-[10.5px] text-fg-3">{VENUE[r.venue] ?? r.venue}</span></span>
              <span className={r.kind === "liquidation" ? "font-semibold text-crit" : "text-fg-2"}>{KIND[r.kind] ?? r.kind}</span>
              <span><SidePill side={r.side} /></span>
              <span className="num text-right text-fg">{usd(r.usd)}</span>
              <span className="num text-right text-fg-2">{fmtPx(r.price)}</span>
              <span className="num text-right text-fg-3">{r.leverage ? `${r.leverage.toFixed(1)}x` : "–"}</span>
              <span className={`num text-right font-semibold ${r.pnl == null ? "text-fg-3" : r.pnl >= 0 ? "text-good" : "text-crit"}`}>{r.pnl == null ? "–" : signedUsd(r.pnl)}</span>
            </div>
          ))}
        </div>
      </Panel>
      <p className="flex items-center gap-1.5 text-[11px] text-fg-3"><GaugeIcon className="size-3" />Liquidation levels are estimates: entry × (1 ∓ 1/leverage), before fees and maintenance margin. Perps skill ranks PnL per dollar traded, shrunk for luck, among traders with 10+ closes.</p>
    </div>
  );
}
