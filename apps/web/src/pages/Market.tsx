// Market page: the price story with every trade, who holds what, the flow, and every signal.
import { useMemo, useState } from "react";
import { useParams } from "react-router";
import { Addr, SkillText } from "../components/Addr";
import { SignalItem } from "../components/SignalItem";
import { Card, CardHead, CategoryChip, Empty, ErrorState, Segmented, SideTag, Skeleton, SkeletonRows, Stat, VenueChip } from "../components/ui";
import { useCandles, useHolders, useMarket, useMarketTrades } from "../lib/api";
import { ago, cents, int, marketTitle, until, usd, utc } from "../lib/format";
import { PriceChart } from "../viz/PriceChart";
import { HolderPack } from "../viz/small";

export default function Market() {
  const { id: raw = "" } = useParams();
  const id = decodeURIComponent(raw);
  const { data, isLoading, error, refetch } = useMarket(id);
  const [interval, setInterval] = useState<string>("auto");
  const candles = useCandles(id, interval === "auto" ? undefined : interval);
  const [minUsd, setMinUsd] = useState<"0" | "100" | "1000">("0");
  const trades = useMarketTrades(id, Number(minUsd), 500);
  const holders = useHolders(id);
  const [onlySkilled, setOnlySkilled] = useState(false);
  const shownTrades = useMemo(() => (trades.data?.trades ?? []).filter((t) => !onlySkilled || (t.skill_pct ?? 0) >= 0.75), [trades.data, onlySkilled]);

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-96" /></div>;
  if (error || !data) return <Card><ErrorState error={error} retry={refetch} /></Card>;
  const m = data.market; const st = data.stats;
  const price = st?.price ?? m.price ?? 0.5;
  const yesHolders = holders.data?.holders.filter((h) => h.outcome_side === "YES") ?? [];
  const noHolders = holders.data?.holders.filter((h) => h.outcome_side === "NO") ?? [];

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2"><VenueChip venue={m.venue} /><CategoryChip category={m.category} />
          <span className="text-xs text-fg-3">{m.status === "resolved" ? <>Resolved <SideTag side={m.resolved_outcome} /></> : m.status}{m.ends_at ? ` · ends ${until(m.ends_at)} (${utc(m.ends_at)})` : ""}</span></div>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <h1 className="max-w-3xl font-display text-2xl font-semibold leading-tight tracking-tight">{marketTitle(m.question, m.id)}</h1>
          <div className="flex items-end gap-6">
            <div className="text-right"><div className="text-xs text-fg-3">YES price</div><div className="num font-display text-3xl font-semibold text-yes">{cents(price)}</div></div>
            {m.lean_yes != null && (m.n_skilled ?? 0) >= 3 && <div className="text-right"><div className="text-xs text-fg-3">Smart-money lean</div><div className="num font-display text-3xl font-semibold text-accent">{cents(m.lean_yes)}</div><div className="text-[11px] text-fg-3">{m.n_skilled} skilled wallets</div></div>}
          </div>
        </div>
        {st && (
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-5">
            <Stat label="Volume" value={usd(st.volume)} sub={`${usd(st.volume_24h)} in 24h`} />
            <Stat label="Trades" value={int(st.trades)} />
            <Stat label="Wallets" value={int(st.wallets)} />
            <Stat label="Usual large trade" value={usd(st.p90_usd)} sub="90th percentile" />
            <Stat label="Last trade" value={ago(st.last)} sub={`first ${ago(st.first)}`} />
          </div>
        )}
      </Card>

      <Card>
        <CardHead title="Who moved the price"
          hint={<>Line = YES price. Bubbles = trades sized by dollars (<span className="text-yes">YES money</span> / <span className="text-no">NO money</span>); a teal ring = a top-10% wallet. Teal markers = signals. Click a bubble for the wallet.</>}
          right={<>
            <Segmented label="Trades shown" value={minUsd} onChange={setMinUsd} options={[{ value: "0", label: "All" }, { value: "100", label: "$100+" }, { value: "1000", label: "$1k+" }]} />
            <button aria-pressed={onlySkilled} onClick={() => setOnlySkilled((v) => !v)} className={`min-h-8 rounded-md border px-2 text-xs ${onlySkilled ? "border-accent text-accent" : "border-line text-fg-3 hover:text-fg-2"}`}>Skilled only</button>
            <Segmented label="Interval" value={interval} onChange={setInterval} options={[{ value: "auto", label: "Auto" }, { value: "5m", label: "5m" }, { value: "1h", label: "1h" }, { value: "1d", label: "1d" }]} />
          </>} />
        <div className="p-3">
          {candles.isLoading ? <Skeleton className="h-[400px]" /> : candles.error ? <ErrorState error={candles.error} retry={candles.refetch} />
            : !candles.data?.candles.length ? <Empty title="No trades yet in this market" />
            : <PriceChart candles={candles.data.candles} trades={shownTrades} signals={data.signals} height={420} />}
          {trades.data && trades.data.trades.length >= 500 && <p className="px-2 pt-1 text-[11px] text-fg-3">Showing the latest 500 trades{minUsd !== "0" ? ` of $${minUsd}+` : ""} as bubbles; the price line uses every trade.</p>}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHead title={holders.data?.holders.length ? `Who holds it: ${yesHolders.length} YES vs ${noHolders.length} NO holders shown` : "Who holds it"} hint="Circle area = position value at the current price, on one scale for both sides. Teal ring = top-10% skill. Click for the wallet." />
          <div className="p-3">{holders.isLoading ? <Skeleton className="h-80" /> : holders.data?.holders.length ? <HolderPack holders={holders.data.holders} price={price} /> : <Empty title="No open positions" />}</div>
        </Card>
        <Card className="lg:col-span-5">
          <CardHead title="Biggest holders" />
          {holders.isLoading ? <SkeletonRows n={8} /> : (
            <div className="max-h-[360px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface text-left text-xs text-fg-3"><tr><th className="px-4 py-2 font-medium">Wallet</th><th className="font-medium">Side</th><th className="px-2 text-right font-medium">Shares</th><th className="px-2 text-right font-medium">Entry</th><th className="px-4 text-right font-medium">Skill</th></tr></thead>
                <tbody>{(holders.data?.holders ?? []).slice(0, 30).map((h) => (
                  <tr key={h.wallet + h.outcome_side} className="border-t border-line">
                    <td className="px-4 py-1.5"><Addr address={h.wallet} skill={h.skill_pct} /></td>
                    <td><SideTag side={h.outcome_side} /></td>
                    <td className="num px-2 text-right">{int(h.net_qty)}</td>
                    <td className="num px-2 text-right text-fg-2">{cents(h.avg_entry)}</td>
                    <td className="px-4 text-right text-xs"><SkillText pct={h.skill_pct} /></td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHead title="Latest trades" />
          {trades.isLoading ? <SkeletonRows n={8} /> : !trades.data?.trades.length ? <Empty title="No trades match" /> : (
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="sticky top-0 bg-surface text-left text-xs text-fg-3"><tr><th className="px-4 py-2 font-medium">Time</th><th className="font-medium">Wallet</th><th className="font-medium">Trade</th><th className="px-2 text-right font-medium">Price</th><th className="px-4 text-right font-medium">USD</th></tr></thead>
                <tbody>{trades.data.trades.slice(0, 150).map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <td className="num px-4 py-1.5 text-xs text-fg-3" title={utc(t.t)}>{ago(t.t)}</td>
                    <td><Addr address={t.wallet} skill={t.skill_pct} /></td>
                    <td className="text-xs"><span className="text-fg-3">{t.side === "BUY" ? "bought" : "sold"}</span> <SideTag side={t.outcome_side} label={t.outcome || t.outcome_side} /></td>
                    <td className="num px-2 text-right text-fg-2">{cents(t.price)}</td>
                    <td className="num px-4 text-right text-fg">{usd(t.usd)}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
        </Card>
        <Card className="lg:col-span-5">
          <CardHead title={data.signals.length ? `${data.signals.length} signal${data.signals.length === 1 ? "" : "s"} on this market` : "Signals"} />
          {data.signals.length ? <div className="max-h-[420px] divide-y divide-line overflow-y-auto">{data.signals.map((s) => <SignalItem key={s.id} s={s} compact />)}</div>
            : <Empty title="No signals on this market yet">Tell scores every trade here as it happens.</Empty>}
        </Card>
      </div>

      {m.rules && (
        <Card>
          <CardHead title="Resolution rules" />
          <p className="whitespace-pre-line p-4 text-sm leading-relaxed text-fg-2">{m.rules}</p>
        </Card>
      )}
    </div>
  );
}
