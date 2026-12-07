// Signal detail: Read it (sentence), See it (price path + score), Prove it (Merkle proof verified in your browser).
import { CheckCircle2, CircleDashed, ExternalLink, ShieldCheck, XCircle } from "lucide-react";
import { Fragment, useState } from "react";
import { Link, useParams } from "react-router";
import { Addr, SkillText } from "../components/Addr";
import { Grade, SignalItem } from "../components/SignalItem";
import { WorldButton } from "../intel/bits";
import { Card, CardHead, CategoryChip, Empty, ErrorState, MarketLink, ScoreBadge, SideTag, Skeleton, Stat, TypeChip, VenueChip } from "../components/ui";
import { reasonsOf, type SignalDetail, useSignal } from "../lib/api";
import { ago, cents, int, marketTitle, short, usd, utc } from "../lib/format";
import { verifySignal, type VerifyStep } from "../lib/verify";
import { PricePath } from "../viz/PriceChart";
import { ScoreBars } from "../viz/small";

function Proof({ d }: { d: SignalDetail }) {
  const [steps, setSteps] = useState<VerifyStep[] | null>(null);
  const [running, setRunning] = useState(false);
  const l = d.ledger;
  if (!l) return <Empty title="Not committed yet">Signals are committed to Solana in a batch every 60 seconds. Refresh in a minute.</Empty>;
  const run = async () => {
    setRunning(true); setSteps([]);
    await verifySignal({ payload: d.signal.payload, payload_hash: d.signal.payload_hash, proof: l.proof, merkle_root: l.merkle_root,
      batch_id: l.batch_id, n_leaves: l.n_leaves, tx_signature: l.tx_signature, cluster: l.cluster }, setSteps);
    setRunning(false);
  };
  const allOk = steps && steps.length >= 3 && steps.every((s) => s.ok !== false);
  return (
    <div className="space-y-3 p-4 text-sm">
      <dl className="num grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
        <dt className="text-fg-3">Payload hash</dt><dd className="truncate text-fg-2" title={d.signal.payload_hash}>{short(d.signal.payload_hash, 12)}</dd>
        <dt className="text-fg-3">Batch</dt><dd className="text-fg-2">#{l.batch_id} · {l.n_leaves} signals · leaf {l.leaf_index}</dd>
        <dt className="text-fg-3">Merkle root</dt><dd className="truncate text-fg-2" title={l.merkle_root}>{short(l.merkle_root, 12)}</dd>
        <dt className="text-fg-3">Committed</dt><dd className="text-fg-2">{utc(l.committed_at)} · Solana {l.cluster}</dd>
        <dt className="text-fg-3">Transaction</dt>
        <dd><a href={l.explorer} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">{short(l.tx_signature, 8)}<ExternalLink aria-hidden className="size-3" /></a></dd>
      </dl>
      <button onClick={run} disabled={running} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-medium text-bg hover:opacity-90 disabled:opacity-60">
        <ShieldCheck aria-hidden className="size-4" />{running ? "Verifying…" : steps ? "Verify again" : "Verify in my browser"}
      </button>
      {steps && (
        <ol className="space-y-2" aria-live="polite">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-2">
              {s.ok === true ? <CheckCircle2 aria-label="passed" className="mt-0.5 size-4 shrink-0 text-good" /> : s.ok === false ? <XCircle aria-label="failed" className="mt-0.5 size-4 shrink-0 text-crit" /> : <CircleDashed aria-label="skipped" className="mt-0.5 size-4 shrink-0 text-fg-3" />}
              <div><div className="text-fg">{s.label}</div><div className="num text-xs text-fg-3">{s.detail}</div></div>
            </li>
          ))}
          {allOk && <li className="rounded-lg bg-accent-soft px-3 py-2 text-xs text-accent">Verified. This signal existed, exactly as shown, when that Solana transaction landed. Checked by your browser against a public Solana RPC, not our server.</li>}
        </ol>
      )}
    </div>
  );
}

export default function Signal() {
  const { id = "" } = useParams();
  const { data, isLoading, error, refetch } = useSignal(id);
  if (isLoading) return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-72" /></div>;
  if (error || !data) return <Card><ErrorState error={error} retry={refetch} /></Card>;
  const s = data.signal; const w = data.wallet;
  const reasons = reasonsOf(s);
  const all = w?.scores.find((x) => x.category === "all");
  const ev = w?.scores.find((x) => x.category === "event");
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2"><TypeChip type={s.type} /><VenueChip venue={s.venue} /><CategoryChip category={s.category} />
          <span className="num text-xs text-fg-3">{s.id} · {utc(s.fired_at)} ({ago(s.fired_at)})</span></div>
        <div className="mt-3 flex items-start gap-4">
          <ScoreBadge score={s.score} size={56} />
          <div className="min-w-0">
            <p className="font-display text-xl leading-snug text-fg">{s.sentence}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-fg-3">
              <MarketLink id={s.market_id} className="text-fg-2">{marketTitle(s.question, s.market_id)}</MarketLink>
              {s.direction && <span className="inline-flex items-center gap-1"><SideTag side={s.direction} /> at <span className="num text-fg-2">{cents(s.price_at_fire)}</span></span>}
              <Grade s={s} />
              {s.resolved_outcome && <span>Resolved <SideTag side={s.resolved_outcome} /></span>}
            </div>
          </div>
          {s.world && !s.resolved_outcome && <div className="ml-auto shrink-0 self-center"><WorldButton link={s.world} size="md" label={s.direction ? `Predict ${s.direction} on World` : undefined} /></div>}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHead title="What the price did around the signal" hint="YES price, 24 hours either side, 5-minute buckets" />
          <div className="p-3">{data.price_path.length > 1 ? <PricePath points={data.price_path} at={s.fired_at} height={260} /> : <Empty title="Not enough trades to draw a price path" />}</div>
        </Card>
        <Card className="lg:col-span-4">
          <CardHead title={`Why it scored ${s.score}`} hint="Every point, from data you can check" />
          <div className="p-4">{reasons.some((r) => r.points > 0 || /size|fresh/.test(r.key)) ? <ScoreBars reasons={reasons} /> :
            <dl className="num grid grid-cols-2 gap-y-1 text-sm">{reasons.map((r) => <Fragment key={r.key}><dt className="text-fg-3">{r.label}</dt><dd className="text-right text-fg">{r.value}</dd></Fragment>)}</dl>}</div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHead title="Who placed it" />
          {w ? (
            <div className="space-y-4 p-4">
              <Addr address={w.address} skill={all?.skill_pct} n={6} />
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Trades" value={int(w.stats?.trades)} />
                <Stat label="Volume" value={usd(w.stats?.volume)} />
                <Stat label="First seen" value={w.stats?.first ? ago(w.stats.first) : "–"} />
                <Stat label="Skill (events)" value={<SkillText pct={ev?.skill_pct} />} sub={ev ? `${ev.n_markets} markets` : "not enough history"} />
                <Stat label="P&L" value={usd(all?.pnl_usd)} />
                <Stat label="Solana age" value={w.profile?.first_tx_at ? ago(w.profile.first_tx_at) : w.profile?.established ? "established" : "–"} />
              </div>
              {w.funding.length > 0 && (
                <div>
                  <div className="mb-1 text-xs text-fg-3">Funded by</div>
                  <ul className="space-y-1 text-xs">{w.funding.slice(0, 5).map((f, i) => (
                    <li key={i} className="flex items-center gap-2"><Addr address={f.funder} />{f.funder_name && <span className="text-fg-2">{f.funder_name}</span>}
                      <span className="num ml-auto text-fg-2">{int(f.amount)} {f.asset}</span><span className="text-fg-3">{ago(f.block_time)}</span></li>))}</ul>
                </div>
              )}
              {w.entities.length > 0 && <div className="text-xs text-fg-3">Part of {w.entities.map((e) => <span key={e.id} className="text-fg-2">{e.display_name ?? e.id} ({e.kind}, {e.size} wallets) </span>)}</div>}
              <Link to={`/w/${w.address}`} className="inline-block text-xs text-accent hover:underline">Full wallet profile →</Link>
            </div>
          ) : <Empty title="This signal is about a market, not one wallet" />}
        </Card>
        <Card className="lg:col-span-7">
          <CardHead title="Prove it" hint="This signal's hash is in a Merkle tree whose root was written to Solana. Check it yourself." />
          <Proof d={data} />
        </Card>
      </div>

      {data.related.length > 0 && (
        <Card>
          <CardHead title="Other signals on this market" />
          <div className="divide-y divide-line">{data.related.map((r) => <SignalItem key={r.id} s={r} compact />)}</div>
        </Card>
      )}
    </div>
  );
}
