// Perps panels for the side-by-side pages: the perps markets list (Markets) and the live perps signals (Signals).
import { useQuery } from "@tanstack/react-query";
import { Activity, Flame, Gauge as GaugeIcon, Radio, Zap } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Column } from "../components/Column";
import { Empty, ErrorState, ScoreBadge, Segmented, SkeletonRows } from "../components/ui";
import { get } from "../lib/api";
import { ago, int, short, usd } from "../lib/format";
import { PhoenixButton } from "./bits";
import { topText } from "./MarketIntel";
import { fmtPx } from "./PerpCharts";
import { CoinIcon, SidePill, VENUE } from "./WalletPerps";
import { usePerpMarkets, usePerpVenues } from "./perpVenues";
export { usePerpMarkets, usePerpVenues };

type VenueF = "all" | "jupiter" | "phoenix" | "velocity";
const COLS = "grid-cols-[minmax(150px,1.4fr)_88px_66px_86px_64px_76px_64px_88px]";

export function PerpMarketsPanel() {
  const q = usePerpMarkets(); const nav = useNavigate();
  const [venue, setVenue] = useState<VenueF>("all"); const [find, setFind] = useState("");
  const rows = (q.data?.markets ?? []).filter((m) => (venue === "all" || m.venues.includes(venue)) && (!find || m.market.toLowerCase().includes(find.toLowerCase().trim())));
  return (
    <Column icon={Zap} title="Perps" sub="Jupiter, Phoenix and Velocity · ranked by 24h volume"
      filters={<>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Ticker, e.g. SOL" aria-label="Search perps"
          className="h-8 w-36 rounded-lg border border-line bg-surface-2 px-2.5 text-[12.5px] text-fg placeholder:text-fg-3" />
        <Segmented label="Venue" value={venue} onChange={setVenue} options={[{ value: "all", label: "All" }, { value: "jupiter", label: "Jupiter" }, { value: "phoenix", label: "Phoenix" }, { value: "velocity", label: "Velocity" }]} />
      </>}
      note="Price: Jupiter's oracle-priced fills where Jupiter trades, else the venue's. Buy share: money opening longs or closing shorts.">
      {q.isLoading ? <SkeletonRows n={12} /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !rows.length ? <Empty title="No perps match" /> : (
        <div className="min-w-[700px]">
          <div className={`sticky top-0 z-10 grid ${COLS} gap-2 border-b border-white/[0.05] bg-surface px-4 py-2 text-[10px] uppercase tracking-[0.12em] text-fg-3`}>
            <span>Market</span><span className="text-right">Price</span><span className="text-right">24h</span><span className="text-right">Volume</span><span className="text-right">Traders</span><span className="text-right">Liquidated</span><span className="text-right">Buying</span><span className="text-right">Trade</span>
          </div>
          {rows.map((m) => (
            <div key={m.market} role="link" tabIndex={0} onClick={() => nav(`/p/${m.market}`)} onKeyDown={(e) => { if (e.key === "Enter") nav(`/p/${m.market}`); }}
              className={`grid ${COLS} cursor-pointer items-center gap-2 border-b border-white/[0.03] px-4 py-2.5 text-[12.5px] hover:bg-white/[0.03]`}>
              <span className="flex min-w-0 items-center gap-2.5"><CoinIcon market={m.market} className="size-7" />
                <span className="min-w-0"><span className="block truncate font-medium text-fg">{m.market.replace(/-PERP$/, "")}</span><span className="block truncate text-[10.5px] text-fg-3">{m.venues.map((v) => VENUE[v] ?? v).join(" · ")}</span></span></span>
              <span className="num text-right text-fg">{fmtPx(m.price)}</span>
              <span className={`num text-right ${m.change_24h == null ? "text-fg-3" : m.change_24h >= 0 ? "text-good" : "text-crit"}`}>{m.change_24h == null ? "–" : `${m.change_24h >= 0 ? "+" : ""}${(m.change_24h * 100).toFixed(1)}%`}</span>
              <span className="num text-right text-fg">{usd(m.vol_24h)}</span>
              <span className="num text-right text-fg-2">{int(m.traders_24h)}</span>
              <span className={`num text-right ${m.liq_24h > 0 ? "text-crit" : "text-fg-3"}`}>{m.liq_24h > 0 ? usd(m.liq_24h) : "–"}</span>
              <span className="text-right">{m.buy_share == null ? <span className="text-fg-3">–</span> : (
                <span className="inline-flex items-center gap-1.5"><span className="relative h-1.5 w-8 overflow-hidden rounded-full bg-no/50"><span className="absolute inset-y-0 left-0 bg-yes" style={{ width: `${m.buy_share * 100}%` }} /></span><span className="num text-[11px] text-fg-2">{Math.round(m.buy_share * 100)}%</span></span>
              )}</span>
              <span className="flex justify-end"><PhoenixButton market={m.market} venues={m.venues} size="chip" /></span>
            </div>
          ))}
        </div>
      )}
    </Column>
  );
}

export type PerpGrade = { h1: number | null; h4: number | null; h24: number | null };
export interface PerpSignal { id: string; type: string; fired_at: string; market: string; venue: string; venues: string[]; wallet: string | null; side: "long" | "short"; usd: number; entries: number; leverage: number | null; price: number | null; skill_pct: number | null; score: number; sentence: string; grade: PerpGrade }
export type PerpBoard = Record<"h1" | "h4" | "h24", { n: number; hit: number | null; avg: number | null }>;
export interface PerpSignalsResponse { signals: PerpSignal[]; scoreboard: Record<"all" | "perp_skilled_open" | "perp_high_leverage" | "perp_liquidation_wave", PerpBoard> & { days: number } }
const PTYPE: Record<string, { label: string; icon: typeof Zap }> = {
  perp_skilled_open: { label: "Skilled trader", icon: GaugeIcon },
  perp_high_leverage: { label: "High leverage", icon: Activity },
  perp_liquidation_wave: { label: "Liquidation wave", icon: Flame },
};
type TypeF = "all" | "perp_skilled_open" | "perp_high_leverage" | "perp_liquidation_wave";

export const usePerpSignals = () => useQuery({ queryKey: ["perp-signals"], staleTime: 30_000, refetchInterval: 60_000, queryFn: () => get<PerpSignalsResponse>("/perps/signals") });

/** The latest grade a signal has: the move in its direction at 24h, else 4h, else 1h. */
export function latestGrade(g: PerpGrade | undefined): { v: number; h: string } | null {
  if (!g) return null;
  return g.h24 != null ? { v: g.h24, h: "24h" } : g.h4 != null ? { v: g.h4, h: "4h" } : g.h1 != null ? { v: g.h1, h: "1h" } : null;
}
export function GradeChip({ g }: { g: PerpGrade | undefined }) {
  const x = latestGrade(g);
  if (!x) return <span className="text-[10.5px] text-fg-3">grading…</span>;
  return <span className={`num inline-flex items-center rounded px-1 text-[10.5px] font-semibold ${x.v > 0 ? "bg-good/10 text-good" : "bg-crit/10 text-crit"}`} title="Price move in the signal's direction since it fired">{x.v > 0 ? "+" : ""}{(x.v * 100).toFixed(1)}% in {x.h}</span>;
}
/** How a rule did over the last 7 days: hit rate and average move at 1h, 4h and 24h. */
export function PerpScoreboard({ board }: { board: PerpBoard | undefined }) {
  if (!board) return null;
  return (
    <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.06]">
      {(["h1", "h4", "h24"] as const).map((k) => { const b = board[k]; return (
        <div key={k} className="bg-surface px-3 py-2">
          <div className="flex items-baseline justify-between"><span className="text-[10px] uppercase tracking-[0.12em] text-fg-3">{k.slice(1)} later</span><span className="num text-[10px] text-fg-3">n={b.n}</span></div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className={`num text-[17px] font-semibold ${b.hit == null ? "text-fg-3" : b.hit > 0.55 ? "text-good" : b.hit < 0.45 ? "text-crit" : "text-fg"}`}>{b.hit == null ? "–" : `${Math.round(b.hit * 100)}%`}</span>
            <span className={`num text-[11px] ${b.avg == null ? "text-fg-3" : b.avg >= 0 ? "text-good" : "text-crit"}`}>{b.avg == null ? "" : `${b.avg >= 0 ? "+" : ""}${(b.avg * 100).toFixed(2)}% avg`}</span>
          </div>
        </div>
      ); })}
    </div>
  );
}

export function PerpSignalsPanel() {
  const q = usePerpSignals();
  const venues = usePerpVenues();
  const [type, setType] = useState<TypeF>("all");
  const rows = (q.data?.signals ?? []).filter((s) => type === "all" || s.type === type);
  const board = q.data?.scoreboard?.[type];
  return (
    <Column icon={Zap} title="Perps signals" sub="Live rules over the last 48 hours · not yet committed on-chain"
      filters={<div className="w-full space-y-2.5">
        <Segmented label="Type" value={type} onChange={setType} options={[{ value: "all", label: "All" }, { value: "perp_skilled_open", label: "Skilled" }, { value: "perp_high_leverage", label: "Leverage" }, { value: "perp_liquidation_wave", label: "Liquidations" }]} />
        <div className="text-[10.5px] uppercase tracking-[0.12em] text-fg-3">How often the price moved its way · last 7 days</div>
        <PerpScoreboard board={board} />
      </div>}
      note="Skilled: a top-10% perps trader (PnL per dollar, shrunk for luck) puts $100k+ on a side. Leverage: $250k+ at 50x or more. Liquidations: one side wiped out at 5x its usual 15-minute level. Graded on the price move in the signal's direction.">
      {q.isLoading ? <SkeletonRows n={10} h="h-16" /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !rows.length ? <Empty title="No perps signals in the last 48 hours" /> : (
        <ul className="divide-y divide-line">
          {rows.map((s) => <PerpSignalItem key={s.id} s={s} venues={venues.get(s.market) ?? s.venues} />)}
        </ul>
      )}
    </Column>
  );
}

/** One perps signal: score, type, venue, side, the sentence, the market and trader, and Trade on Phoenix. */
export function PerpSignalItem({ s, venues }: { s: PerpSignal; venues: string[] }) {
  const T = PTYPE[s.type] ?? { label: s.type, icon: Radio };
  return (
    <li className="flex gap-3 px-4 py-3 hover:bg-white/[0.02]">
      <ScoreBadge score={s.score} size={38} />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-1.5 py-0.5 font-medium text-accent"><T.icon className="size-3" />{T.label}</span>
          <span className="rounded-md bg-white/[0.04] px-1.5 py-0.5 text-fg-3">{VENUE[s.venue] ?? s.venue}</span>
          <SidePill side={s.side} />
          <span className="ml-auto text-fg-3">{ago(s.fired_at)}</span>
        </div>
        <p className="text-[13px] leading-snug text-fg">{s.sentence}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-fg-3">
          <Link to={`/p/${s.market}`} className="inline-flex items-center gap-1.5 text-fg-2 hover:text-accent"><CoinIcon market={s.market} className="size-4" />{s.market}</Link>
          {s.wallet && <Link to={`/w/${s.wallet}?tab=perps`} className="num hover:text-accent">{short(s.wallet, 4)}{s.skill_pct != null && s.skill_pct >= 0.9 ? <span className="ml-1 text-accent">{topText(s.skill_pct)}</span> : null}</Link>}
          {s.leverage ? <span className="num">{Math.round(s.leverage)}x</span> : null}
          {s.price ? <span className="num">at {fmtPx(s.price)}</span> : null}
          <GradeChip g={s.grade} />
          <PhoenixButton market={s.market} venues={venues} size="xs" className="ml-auto" />
        </div>
      </div>
    </li>
  );
}
