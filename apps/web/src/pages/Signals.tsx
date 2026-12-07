// Signals: prediction-market signals (committed on-chain, graded, with World links) and perps signals, side by side.
import { ShieldCheck } from "lucide-react";
import { useSearchParams } from "react-router";
import { Column } from "../components/Column";
import { SignalItem } from "../components/SignalItem";
import { Empty, ErrorState, Segmented, SkeletonRows } from "../components/ui";
import { PerpSignalsPanel } from "../intel/PerpsPanels";
import { useSignals } from "../lib/api";
import { TYPE_LABEL } from "../lib/format";

function PredictionSignals() {
  const [params, setParams] = useSearchParams();
  const venue = params.get("venue") ?? "all";
  const type = params.get("type") ?? "";
  const minScore = Number(params.get("min_score") ?? 0);
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v && v !== "all" && v !== "0") p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const { data, isLoading, error, refetch } = useSignals({ venue, type: type || undefined, min_score: minScore || undefined, limit: 200 });
  return (
    <Column logos={["world", "polymarket"]} title="Prediction-market signals" sub="Committed to Solana within a minute · graded when the market resolves"
      filters={<>
        <Segmented label="Venue" value={venue} onChange={(v) => set("venue", v)} options={[{ value: "all", label: "All" }, { value: "world", label: "World" }, { value: "polymarket", label: "Polymarket" }]} />
        <select value={type} onChange={(e) => set("type", e.target.value)} aria-label="Signal type" className="h-8 rounded-lg border border-line bg-surface-2 px-2 text-[12.5px] text-fg-2">
          <option value="">All types</option>
          {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Segmented label="Minimum score" value={String(minScore)} onChange={(v) => set("min_score", v)} options={[{ value: "0", label: "Any" }, { value: "50", label: "50+" }, { value: "70", label: "70+" }]} />
      </>}
      note={<span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-accent" />Polymarket signals link to the same market on World when it's listed there.</span>}>
      {isLoading ? <SkeletonRows n={10} h="h-16" /> : error ? <ErrorState error={error} retry={refetch} />
        : !data?.signals.length ? <Empty title="No signals match these filters">The engine checks every trade on both venues every 30 seconds; new signals appear here automatically.</Empty>
        : <div className="divide-y divide-line">{data.signals.map((s) => <SignalItem key={s.id} s={s} />)}</div>}
    </Column>
  );
}

export default function Signals() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-[22px] font-semibold tracking-tight text-fg">Signals</h1>
        <p className="mt-0.5 text-[13px] text-fg-3">Every signal Tell has fired, newest first: prediction markets on the left, perps on the right.</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <PredictionSignals />
        <PerpSignalsPanel />
      </div>
    </div>
  );
}
