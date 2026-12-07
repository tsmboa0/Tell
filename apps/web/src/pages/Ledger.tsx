// Ledger: Tell grades itself in public. Every batch of signals is a Merkle root on Solana.
import { ExternalLink, Search } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Card, CardHead, Empty, ErrorState, PageTitle, SkeletonRows } from "../components/ui";
import { useBatches, useLedgerStats, useSignals } from "../lib/api";
import { ago, pct, short, TYPE_LABEL, utc, VENUE_LABEL } from "../lib/format";
import { ReceiptsWall } from "../viz/small";

export default function Ledger() {
  const batches = useBatches();
  const stats = useLedgerStats();
  const signals = useSignals({ limit: 200 });
  const [id, setId] = useState("");
  const nav = useNavigate();
  return (
    <>
      <PageTitle title="Signal Ledger" sub="Every signal is hashed and committed to Solana within a minute of firing, before its market resolves. Nothing can be quietly edited or deleted afterwards." />
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHead title="Verify a signal" hint="Your browser recomputes the hash, walks the Merkle proof and reads the Solana transaction itself." />
          <form className="flex gap-2 p-4" onSubmit={(e) => { e.preventDefault(); const v = id.trim().toUpperCase(); if (/^S-[A-Z0-9]{6,20}$/.test(v)) nav(`/signals/${v}`); }}>
            <label htmlFor="sid" className="sr-only">Signal id</label>
            <input id="sid" value={id} onChange={(e) => setId(e.target.value)} placeholder="Signal id, e.g. S-1A2B3C4D5E" autoComplete="off" spellCheck={false}
              className="num h-10 flex-1 rounded-lg border border-line bg-surface-2 px-3 text-sm text-fg placeholder:text-fg-3" />
            <button type="submit" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-bg hover:opacity-90"><Search aria-hidden className="size-4" />Open</button>
          </form>
        </Card>
        <Card className="lg:col-span-7">
          <CardHead title="How each signal type has done" hint="Edge = win rate minus average price paid. Positive edge means the signal knew something the price didn't." />
          {stats.isLoading ? <SkeletonRows n={4} /> : stats.error ? <ErrorState error={stats.error} retry={stats.refetch} /> : !stats.data?.by_type.length ? <Empty title="No signals graded yet">Grades appear as markets resolve.</Empty> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-fg-3"><tr><th className="px-4 py-2 font-medium">Type</th><th className="font-medium">Venue</th><th className="px-2 text-right font-medium">Fired</th><th className="px-2 text-right font-medium">Graded</th><th className="px-2 text-right font-medium">Win rate</th><th className="px-4 text-right font-medium">Edge</th></tr></thead>
              <tbody>{stats.data.by_type.map((r) => (
                <tr key={r.type + r.venue} className="border-t border-line">
                  <td className="px-4 py-2 text-fg">{TYPE_LABEL[r.type] ?? r.type}</td><td className="text-fg-2">{VENUE_LABEL[r.venue] ?? r.venue}</td>
                  <td className="num px-2 text-right">{r.fired}</td><td className="num px-2 text-right">{r.graded}</td>
                  <td className="num px-2 text-right">{r.graded ? pct(r.win_rate) : "–"}</td>
                  <td className={`num px-4 text-right ${r.edge == null ? "text-fg-3" : r.edge >= 0 ? "text-good" : "text-crit"}`}>{r.edge == null ? "–" : `${r.edge >= 0 ? "+" : "−"}${Math.abs(Math.round(r.edge * 100))}¢`}</td>
                </tr>))}</tbody>
            </table>
          )}
        </Card>
      </div>
      <Card className="mt-4">
        <CardHead title="Receipts" hint="One square per signal, oldest first. Green = right, red = wrong, grey = pending. Brighter = higher score." />
        <div className="p-4">{signals.data?.signals.length ? <ReceiptsWall signals={signals.data.signals} /> : <Empty title="No signals yet" />}</div>
      </Card>
      <Card className="mt-4">
        <CardHead title="Committed batches" />
        {batches.isLoading ? <SkeletonRows n={6} /> : batches.error ? <ErrorState error={batches.error} retry={batches.refetch} /> : !batches.data?.batches.length ? <Empty title="No batches yet">The first batch is written within a minute of the first signal.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs text-fg-3"><tr><th className="px-4 py-2 font-medium">Batch</th><th className="font-medium">Committed</th><th className="px-2 text-right font-medium">Signals</th><th className="font-medium">Merkle root</th><th className="px-4 font-medium">Solana transaction</th></tr></thead>
            <tbody>{batches.data.batches.map((b) => (
              <tr key={b.id} className="border-t border-line">
                <td className="num px-4 py-2">#{b.id}</td>
                <td className="text-fg-2" title={utc(b.committed_at)}>{ago(b.committed_at)}</td>
                <td className="num px-2 text-right">{b.n_leaves}</td>
                <td className="num text-xs text-fg-2" title={b.merkle_root}>{short(b.merkle_root, 10)}</td>
                <td className="px-4"><a href={b.explorer} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-1 text-xs text-accent hover:underline">{short(b.tx_signature, 8)} · {b.cluster}<ExternalLink aria-hidden className="size-3" /></a></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}
