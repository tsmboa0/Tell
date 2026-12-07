// Leaderboard: prediction markets and perps side by side, each in its own scrolling column with its own filter.
// Prediction markets: skill = average edge per resolved market (win rate minus price paid), shrunk toward zero until
// there's enough history to tell skill from luck. Perps: realized PnL among traders with 10+ closing trades.
// Rows open the wallet page on the matching tab.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Glyph } from "../components/Addr";
import { Column } from "../components/Column";
import { Empty, ErrorState, Segmented, SkeletonRows } from "../components/ui";
import { PhoenixButton } from "../intel/bits";
import { signedUsd, topText } from "../intel/MarketIntel";
import { CoinIcon, VENUE } from "../intel/WalletPerps";
import { get, useLeaderboard } from "../lib/api";
import { ago, int, pct, short, usd } from "../lib/format";
import { Trophy, Zap } from "lucide-react";

interface PerpRow { address: string; volume: number; trades: number; pnl: number; closes: number; win_rate: number | null; liquidations: number; venues: string[]; top_market: string; last: string | null; max_leverage: number | null; skill_pct: number | null; resolvable: boolean }

const Rank = ({ i }: { i: number }) => <span className={`num inline-grid size-6 place-items-center rounded-full text-[11px] ${i < 3 ? "bg-accent/12 font-semibold text-accent ring-1 ring-accent/30" : "text-fg-3"}`}>{i + 1}</span>;
const Who = ({ address, skill }: { address: string; skill: number | null }) => (
  <span className="flex min-w-0 items-center gap-2"><Glyph address={address} skill={skill} size={20} /><span className="num truncate text-fg">{short(address, 4)}</span>
    {skill != null && <span className={`shrink-0 rounded-full px-1.5 text-[10px] ${skill >= 0.9 ? "bg-accent/12 text-accent" : "bg-white/[0.05] text-fg-3"}`}>{topText(skill)}</span>}</span>
);
const HEAD = "sticky top-0 z-10 grid gap-2 border-b border-white/[0.05] bg-surface px-4 py-2 text-[10px] uppercase tracking-[0.12em] text-fg-3";
const ROW = "grid cursor-pointer items-center gap-2 border-b border-white/[0.03] px-4 py-2.5 text-[12.5px] hover:bg-white/[0.03]";

const PM_COLS = "grid-cols-[34px_minmax(190px,1fr)_62px_80px_84px_64px_58px]";
function PmBoard() {
  const [segment, setSegment] = useState<"event" | "fast" | "all">("event");
  const { data, isLoading, error, refetch } = useLeaderboard(segment);
  const nav = useNavigate();
  return (
    <Column logos={["world", "polymarket"]} title="Prediction markets" sub="Ranked by skill: edge per resolved market, shrunk for luck · 5+ markets"
      filters={<Segmented label="Segment" value={segment} onChange={setSegment} options={[{ value: "event", label: "Event markets" }, { value: "fast", label: "Fast crypto" }, { value: "all", label: "All" }]} />}>
      {isLoading ? <SkeletonRows n={12} /> : error ? <ErrorState error={error} retry={refetch} /> : !data?.wallets.length ? <Empty title="No wallets with enough resolved markets yet" /> : (
        <div className="min-w-[600px]">
          <div className={`${HEAD} ${PM_COLS}`}><span>#</span><span>Wallet</span><span className="text-right">Markets</span><span className="text-right">Volume</span><span className="text-right">PnL</span><span className="text-right">ROI</span><span className="text-right">Edge</span></div>
          {data.wallets.map((w, i) => (
            <div key={w.address} role="link" tabIndex={0} onClick={() => nav(`/w/${w.address}`)} onKeyDown={(e) => { if (e.key === "Enter") nav(`/w/${w.address}`); }} className={`${ROW} ${PM_COLS}`}>
              <Rank i={i} /><Who address={w.address} skill={w.skill_pct} />
              <span className="num text-right text-fg-2">{int(w.n_markets)}</span>
              <span className="num text-right text-fg-2">{usd(w.volume_usd)}</span>
              <span className={`num text-right font-semibold ${w.pnl_usd >= 0 ? "text-good" : "text-crit"}`}>{signedUsd(w.pnl_usd)}</span>
              <span className="num text-right text-fg-2">{pct(w.roi, true)}</span>
              <span className="num text-right text-fg">{w.edge >= 0 ? "+" : "−"}{Math.abs(Math.round(w.edge * 100))}¢</span>
            </div>
          ))}
        </div>
      )}
    </Column>
  );
}

const PERP_COLS = "grid-cols-[34px_minmax(170px,1fr)_120px_78px_84px_76px_44px_56px_72px_76px]";
function PerpBoard() {
  const [venue, setVenue] = useState<"all" | "jupiter" | "phoenix" | "velocity">("all");
  const q = useQuery({ queryKey: ["perp-board", venue], staleTime: 300_000, queryFn: () => get<{ traders: PerpRow[] }>(`/leaderboard/perps${venue === "all" ? "" : `?venue=${venue}`}`) });
  const nav = useNavigate();
  return (
    <Column icon={Zap} title="Perps" sub="Ranked by realized PnL · 10+ closing trades · skill badge: PnL per dollar traded, shrunk for luck"
      filters={<Segmented label="Venue" value={venue} onChange={setVenue} options={[{ value: "all", label: "All" }, { value: "jupiter", label: "Jupiter" }, { value: "phoenix", label: "Phoenix" }, { value: "velocity", label: "Velocity" }]} />}>
      {q.isLoading ? <SkeletonRows n={12} /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data?.traders.length ? <Empty title="No perps traders with 10+ closes yet" /> : (
        <div className="min-w-[860px]">
          <div className={`${HEAD} ${PERP_COLS}`}><span>#</span><span>Trader</span><span>Mostly</span><span className="text-right">Volume</span><span className="text-right">Realized</span><span className="text-right">Won</span><span className="text-right">Liq.</span><span className="text-right">Max lev.</span><span className="text-right">Last trade</span><span className="text-right">Trade</span></div>
          {q.data.traders.map((t, i) => (
            <div key={t.address} role="link" tabIndex={0} title={t.resolvable ? undefined : "Velocity account: owner wallet not resolved yet"}
              onClick={() => t.resolvable && nav(`/w/${t.address}?tab=perps`)} onKeyDown={(e) => { if (e.key === "Enter" && t.resolvable) nav(`/w/${t.address}?tab=perps`); }} className={`${ROW} ${PERP_COLS}`}>
              <Rank i={i} /><Who address={t.address} skill={t.skill_pct} />
              <span className="flex min-w-0 items-center gap-1.5"><CoinIcon market={t.top_market} className="size-5" /><span className="text-fg-2">{t.top_market.replace(/-PERP$/, "")}</span><span className="truncate text-[10.5px] text-fg-3">{t.venues.map((v) => VENUE[v] ?? v).join(" · ")}</span></span>
              <span className="num text-right text-fg-2">{usd(t.volume)}</span>
              <span className={`num text-right font-semibold ${t.pnl >= 0 ? "text-good" : "text-crit"}`}>{signedUsd(t.pnl)}</span>
              <span className="num text-right text-fg-2">{t.win_rate == null ? "–" : `${Math.round(t.win_rate * 100)}%`}</span>
              <span className={`num text-right ${t.liquidations ? "text-crit" : "text-fg-3"}`}>{t.liquidations || "–"}</span>
              <span className="num text-right text-fg-3">{t.max_leverage ? `${Math.round(t.max_leverage)}x` : "–"}</span>
              <span className="text-right text-[11.5px] text-fg-3">{t.last ? ago(t.last) : "–"}</span>
              <span className="flex justify-end"><PhoenixButton market={t.top_market} venues={t.venues} size="chip" /></span>
            </div>
          ))}
        </div>
      )}
    </Column>
  );
}

export default function Leaderboard() {
  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-fg-3"><Trophy className="size-3 text-accent" />Leaderboard</div>
        <h1 className="mt-1 font-display text-[22px] font-semibold tracking-tight text-fg">The most skilled wallets</h1>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <PmBoard />
        <PerpBoard />
      </div>
    </div>
  );
}
