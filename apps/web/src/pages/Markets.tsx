// Markets: prediction markets and perps side by side, each in its own column with its own filters and scrolling.
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Column } from "../components/Column";
import { CategoryChip, Empty, ErrorState, Segmented, SkeletonRows } from "../components/ui";
import { WorldButton } from "../intel/bits";
import { PerpMarketsPanel } from "../intel/PerpsPanels";
import { useMarkets } from "../lib/api";
import { ago, CATEGORY_LABEL, cents, int, marketTitle, move, until, usd } from "../lib/format";

const COLS = "grid-cols-[minmax(220px,1fr)_52px_56px_80px_60px_56px_62px_72px]";

function PredictionMarkets() {
  const [params, setParams] = useSearchParams(); const nav = useNavigate();
  const venue = params.get("venue") ?? "all";
  const status = params.get("status") ?? "open";
  const category = params.get("category") ?? "";
  const [q, setQ] = useState(params.get("q") ?? "");
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v && v !== "all") p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  useEffect(() => { const t = setTimeout(() => set("q", q.trim()), 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, isLoading, error, refetch, isFetching } = useMarkets({ venue, status, category: category || undefined, q: params.get("q") || undefined, limit: 100 });
  return (
    <Column logos={["world", "polymarket"]} title="Prediction markets" sub={isFetching && !isLoading ? "Updating…" : "World and Polymarket · ranked by 24h volume"}
      filters={<>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" aria-label="Search markets" autoComplete="off"
          className="h-8 w-44 rounded-lg border border-line bg-surface-2 px-2.5 text-[12.5px] text-fg placeholder:text-fg-3" />
        <Segmented label="Venue" value={venue} onChange={(v) => set("venue", v)} options={[{ value: "all", label: "All" }, { value: "world", label: "World" }, { value: "polymarket", label: "Polymarket" }]} />
        <Segmented label="Status" value={status} onChange={(v) => set("status", v)} options={[{ value: "open", label: "Open" }, { value: "resolved", label: "Resolved" }, { value: "any", label: "Any" }]} />
        <select value={category} onChange={(e) => set("category", e.target.value)} aria-label="Category" className="h-8 rounded-lg border border-line bg-surface-2 px-2 text-[12.5px] text-fg-2">
          <option value="">All categories</option>
          {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </>}
      note="Lean: where skilled wallets' money implies the YES price should be (3+ skilled wallets).">
      {isLoading ? <SkeletonRows n={12} /> : error ? <ErrorState error={error} retry={refetch} /> : !data?.markets.length ? <Empty title="No markets traded in the last 7 days match these filters" /> : (
        <div className="min-w-[760px]">
          <div className={`sticky top-0 z-10 grid ${COLS} gap-2 border-b border-white/[0.05] bg-surface px-4 py-2 text-[10px] uppercase tracking-[0.12em] text-fg-3`}>
            <span>Market</span><span className="text-right">YES</span><span className="text-right">24h</span><span className="text-right">Volume</span><span className="text-right">Wallets</span><span className="text-right">Lean</span><span className="text-right">Ends</span><span className="text-right">Trade</span>
          </div>
          {data.markets.map((m) => (
            <div key={m.id} role="link" tabIndex={0} onClick={() => nav(`/m/${encodeURIComponent(m.id)}`)} onKeyDown={(e) => { if (e.key === "Enter") nav(`/m/${encodeURIComponent(m.id)}`); }}
              className={`grid ${COLS} cursor-pointer items-center gap-2 border-b border-white/[0.03] px-4 py-2.5 text-[12.5px] hover:bg-white/[0.03]`}>
              <span className="min-w-0">
                <span className="line-clamp-1 text-fg">{marketTitle(m.question, m.id)}</span>
                <span className="mt-1 flex items-center gap-1.5">
                  <img src={`${import.meta.env.BASE_URL}brand/sources/${m.venue === "world" ? "world" : "polymarket"}.png`} alt={m.venue} className="size-3.5 rounded-full" />
                  <CategoryChip category={m.category} />
                  {m.status !== "open" && <span className="text-[11px] text-fg-3">{m.status}{m.resolved_outcome ? ` · ${m.resolved_outcome}` : ""}</span>}
                  <span className="truncate text-[11px] text-fg-3">{ago(m.last_trade)}</span>
                </span>
              </span>
              <span className="num text-right text-fg">{cents(m.price)}</span>
              <span className={`num text-right ${m.change_24h == null ? "text-fg-3" : m.change_24h >= 0 ? "text-yes" : "text-no"}`}>{move(m.change_24h)}</span>
              <span className="num text-right text-fg">{usd(m.volume_24h)}</span>
              <span className="num text-right text-fg-2">{int(m.wallets_24h)}</span>
              <span className="num text-right">{m.lean_yes != null && (m.n_skilled ?? 0) >= 3 ? <span className="text-accent" title={`${m.n_skilled} skilled wallets`}>{cents(m.lean_yes)}</span> : <span className="text-fg-3">–</span>}</span>
              <span className="num text-right text-fg-3">{m.ends_at ? until(m.ends_at) : "–"}</span>
              <span className="flex justify-end">{m.world && m.world.status !== "none" && m.status === "open" ? <WorldButton link={m.world} size="chip" /> : <span className="text-fg-3">–</span>}</span>
            </div>
          ))}
        </div>
      )}
    </Column>
  );
}

export default function Markets() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-[22px] font-semibold tracking-tight text-fg">Markets</h1>
        <p className="mt-0.5 text-[13px] text-fg-3">Prediction markets and perps, side by side. Click any row for its full read.</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <PredictionMarkets />
        <PerpMarketsPanel />
      </div>
    </div>
  );
}
