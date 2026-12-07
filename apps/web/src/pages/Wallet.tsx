// Wallet profile: who this is, how good they are, where their money came from, what they hold.
import { useMemo } from "react";
import { useParams } from "react-router";
import { Addr, Glyph, SkillText } from "../components/Addr";
import { SignalItem } from "../components/SignalItem";
import { Card, CardHead, CategoryChip, Empty, ErrorState, MarketLink, SideTag, Skeleton, SkeletonRows, Stat, VenueChip } from "../components/ui";
import { useWallet } from "../lib/api";
import { ago, cents, int, marketTitle, pct, usd, utc } from "../lib/format";
import { Bars } from "../viz/small";

const SEGMENT_LABEL: Record<string, string> = { all: "All markets", event: "Event markets", fast: "Fast crypto markets" };

export default function Wallet() {
  const { address = "" } = useParams();
  const { data, isLoading, error, refetch } = useWallet(address);
  const daily = useMemo(() => (data?.daily ?? []).slice(-60), [data]);
  if (isLoading) return <div className="space-y-4"><Skeleton className="h-36" /><Skeleton className="h-80" /></div>;
  if (error || !data) return <Card><ErrorState error={error} retry={refetch} /></Card>;
  const all = data.scores.find((s) => s.category === "all");
  const open = data.positions.filter((p) => !p.resolved && p.net_qty > 0.5);
  const closed = data.positions.filter((p) => p.resolved);
  const fresh = data.stats?.first && Date.now() - +new Date(data.stats.first) < 7 * 86400_000;
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start gap-4">
          <Glyph address={data.address} skill={all?.skill_pct} size={56} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><VenueChip venue={data.venue} />
              {fresh && <span className="rounded-md bg-heat-2/20 px-1.5 py-0.5 text-[11px] font-medium text-heat-3">New: first trade {ago(data.stats!.first)}</span>}
              {data.entities.map((e) => <span key={e.id} className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] text-accent">{e.kind === "family" ? "Funding family" : "Linked group"} · {e.size ?? "?"} wallets{e.role === "funder" ? " · funder" : ""}</span>)}
            </div>
            <h1 className="num mt-1 break-all text-lg font-semibold text-fg">{data.address}</h1>
            <p className="mt-1 text-sm text-fg-3">
              {all ? <>Skill <SkillText pct={all.skill_pct} /> across {all.n_markets} resolved markets · P&L <span className={all.pnl_usd >= 0 ? "text-good" : "text-crit"}>{usd(all.pnl_usd)}</span> · ROI {pct(all.roi, true)}</> : "Not enough resolved markets for a skill score yet (needs 5)."}
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4 lg:grid-cols-6">
          <Stat label="Trades" value={int(data.stats?.trades)} />
          <Stat label="Volume" value={usd(data.stats?.volume)} />
          <Stat label="Markets" value={int(data.stats?.markets)} />
          <Stat label="First trade" value={ago(data.stats?.first)} sub={utc(data.stats?.first)} />
          <Stat label="Last trade" value={ago(data.stats?.last)} />
          <Stat label="Solana age" value={data.profile?.first_tx_at ? ago(data.profile.first_tx_at) : data.profile?.established ? "established" : "–"} sub={data.profile ? undefined : "funding trail not fetched yet"} />
        </div>
        {daily.length > 1 && <div className="mt-4"><div className="mb-1 text-xs text-fg-3">Daily volume, last {daily.length} active days</div><Bars values={daily.map((d) => d.bought + d.sold)} height={36} color="var(--fg-3)" label="Daily trading volume" /></div>}
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHead title="Track record" hint="Skill = edge per market, shrunk toward zero until there's enough history. Edge = win rate minus average price paid." />
          {data.scores.length ? (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="text-left text-xs text-fg-3"><tr><th className="px-4 py-2 font-medium">Segment</th><th className="px-2 text-right font-medium">Markets</th><th className="px-2 text-right font-medium">Volume</th><th className="px-2 text-right font-medium">P&L</th><th className="px-2 text-right font-medium">Edge</th><th className="px-4 text-right font-medium">Skill</th></tr></thead>
              <tbody>{data.scores.filter((s) => !s.category.startsWith("cat:") || s.n_markets >= 3).map((s) => (
                <tr key={s.category} className="border-t border-line">
                  <td className="px-4 py-2 text-fg-2">{SEGMENT_LABEL[s.category] ?? s.category.replace("cat:", "")}</td>
                  <td className="num px-2 text-right">{s.n_markets}</td><td className="num px-2 text-right">{usd(s.volume_usd)}</td>
                  <td className={`num px-2 text-right ${s.pnl_usd >= 0 ? "text-good" : "text-crit"}`}>{usd(s.pnl_usd)}</td>
                  <td className="num px-2 text-right">{s.edge != null ? `${s.edge >= 0 ? "+" : "−"}${Math.abs(Math.round(s.edge * 100))}¢` : "–"}</td>
                  <td className="px-4 text-right"><SkillText pct={s.skill_pct} /></td>
                </tr>))}</tbody>
            </table></div>
          ) : <Empty title="No resolved positions yet" />}
        </Card>
        <Card className="lg:col-span-5">
          <CardHead title="Where the money came from" hint="Inbound transfers before and around its first trade" />
          {data.funding.length ? (
            <ul className="divide-y divide-line">{data.funding.map((f, i) => (
              <li key={i} className="flex items-center gap-2 px-4 py-2 text-xs">
                <Addr address={f.funder} />
                {f.funder_name ? <span className="text-fg-2">{f.funder_name}</span> : f.funder_role ? <span className="text-fg-3">{f.funder_role}</span> : null}
                <span className="num ml-auto text-fg">{int(f.amount)} {f.asset}</span>
                <span className="text-fg-3" title={utc(f.block_time)}>{f.minutes_before_first_world != null ? (f.minutes_before_first_world >= 0 ? `${Math.round(f.minutes_before_first_world)}m before first trade` : "after first trade") : ago(f.block_time)}</span>
              </li>))}</ul>
          ) : <Empty title={data.venue === "world" ? "Funding trail not fetched yet" : "Funding trails are World-only for now"}>{data.venue === "world" ? "Tell fetches funding trails for wallets behind signals and for skilled wallets first." : "Polygon funding trails are on the roadmap."}</Empty>}
        </Card>
      </div>

      <Card>
        <CardHead title={`Open positions (${open.length})`} />
        {open.length ? <PositionTable rows={open} /> : <Empty title="No open positions" />}
      </Card>
      {closed.length > 0 && <Card><CardHead title={`Resolved positions (${closed.length})`} /><PositionTable rows={closed.slice(0, 100)} resolved /></Card>}

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHead title="Recent trades" />
          {data.recent.length ? (
            <div className="max-h-[420px] overflow-auto"><table className="w-full min-w-[560px] text-sm">
              <tbody>{data.recent.map((t) => (
                <tr key={t.id} className="border-t border-line first:border-0">
                  <td className="num px-4 py-1.5 text-xs text-fg-3" title={utc(t.t)}>{ago(t.t)}</td>
                  <td className="max-w-[36ch]"><MarketLink id={t.market_id} className="line-clamp-1 text-fg-2">{marketTitle(t.question, t.market_id)}</MarketLink></td>
                  <td className="text-xs"><span className="text-fg-3">{t.side === "BUY" ? "bought" : "sold"}</span> <SideTag side={t.outcome_side} label={t.outcome || t.outcome_side} /></td>
                  <td className="num px-2 text-right text-fg-2">{cents(t.price)}</td>
                  <td className="num px-4 text-right text-fg">{usd(t.usd)}</td>
                </tr>))}</tbody>
            </table></div>
          ) : <Empty title="No trades" />}
        </Card>
        <Card className="lg:col-span-5">
          <CardHead title="Signals on this wallet" />
          {data.signals.length ? <div className="max-h-[420px] divide-y divide-line overflow-y-auto">{data.signals.map((s) => <SignalItem key={s.id} s={s} compact />)}</div> : <Empty title="No signals on this wallet" />}
        </Card>
      </div>
    </div>
  );
}

function PositionTable({ rows, resolved = false }: { rows: Array<import("../lib/api").WalletDetail["positions"][number]>; resolved?: boolean }) {
  return (
    <div className="max-h-[440px] overflow-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="sticky top-0 bg-surface text-left text-xs text-fg-3"><tr><th className="px-4 py-2 font-medium">Market</th><th className="font-medium">Side</th><th className="px-2 text-right font-medium">Shares</th><th className="px-2 text-right font-medium">Entry</th><th className="px-2 text-right font-medium">Paid</th><th className="px-4 text-right font-medium">{resolved ? "Result" : "Last trade"}</th></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={p.market_id + p.outcome_side} className="border-t border-line">
            <td className="max-w-[44ch] px-4 py-1.5"><MarketLink id={p.market_id} className="line-clamp-1 text-fg">{marketTitle(p.question, p.market_id)}</MarketLink><CategoryChip category={p.category} /></td>
            <td><SideTag side={p.outcome_side} /></td>
            <td className="num px-2 text-right">{int(p.net_qty)}</td>
            <td className="num px-2 text-right text-fg-2">{cents(p.entry_price)}</td>
            <td className="num px-2 text-right text-fg-2">{usd(p.buy_paid)}</td>
            <td className="num px-4 text-right text-xs">{resolved ? (p.pnl != null ? <span className={p.pnl >= 0 ? "text-good" : "text-crit"}>{p.won ? "Won" : "Lost"} {usd(p.pnl)}</span> : p.won == null ? "–" : p.won ? <span className="text-good">Won</span> : <span className="text-crit">Lost</span>) : <span className="text-fg-3">{ago(p.last_trade)}</span>}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

export function WalletLoading() { return <SkeletonRows n={6} />; }
