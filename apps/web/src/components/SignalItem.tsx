// One signal in a feed: Read it (sentence), the chips to dig in, and its grade once the market resolves.
import { WorldButton } from "../intel/bits";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import { Link } from "react-router";
import type { Signal } from "../lib/api";
import { ago, cents, marketTitle, utc } from "../lib/format";
import { Addr } from "./Addr";
import { CategoryChip, MarketLink, ScoreBadge, SideTag, TypeChip, VenueChip } from "./ui";

export function Grade({ s }: { s: Signal }) {
  if (s.status === "void") return <span className="text-[11px] text-fg-3" title="Kept on the ledger, excluded from grading">voided</span>;
  if (!s.grade) return <span className="text-[11px] text-fg-3">{s.market_status === "resolved" ? "void" : "pending"}</span>;
  return s.grade.won
    ? <span className="inline-flex items-center gap-1 text-[11px] font-medium text-good"><CheckCircle2 aria-hidden className="size-3.5" />Right · {s.grade.edge != null ? `+${Math.round(s.grade.edge * 100)}¢` : ""}</span>
    : <span className="inline-flex items-center gap-1 text-[11px] font-medium text-crit"><XCircle aria-hidden className="size-3.5" />Wrong · {s.grade.edge != null ? `${Math.round(s.grade.edge * 100)}¢` : ""}</span>;
}

export function SignalItem({ s, compact = false }: { s: Signal; compact?: boolean }) {
  return (
    <article className="slide-in group relative flex gap-3 px-4 py-3 hover:bg-surface-2/60">
      <ScoreBadge score={s.score} size={compact ? 34 : 40} />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <TypeChip type={s.type} />
          <VenueChip venue={s.venue} />
          {!compact && <CategoryChip category={s.category} />}
          <span className="ml-auto text-[11px] text-fg-3" title={utc(s.fired_at)}>{ago(s.fired_at)}</span>
        </div>
        <p className={`text-fg ${compact ? "text-[13px] leading-snug" : "text-sm leading-relaxed"}`}>
          <Link to={`/signals/${s.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">{s.sentence}</Link>
        </p>
        <div className="relative z-10 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-3">
          {s.direction && <span className="inline-flex items-center gap-1"><SideTag side={s.direction} /> at <span className="num text-fg-2">{cents(s.price_at_fire)}</span></span>}
          {s.wallet && <Addr address={s.wallet} />}
          {!compact && <MarketLink id={s.market_id} className="max-w-[28ch] truncate">{marketTitle(s.question, s.market_id)}</MarketLink>}
          <Grade s={s} />
          {s.batch_id && <span className="inline-flex items-center gap-1 text-accent" title="Committed to Solana"><ShieldCheck aria-hidden className="size-3.5" />on-chain</span>}
          {s.world && s.world.status !== "none" && <WorldButton link={s.world} size={compact ? "xs" : "sm"} label={compact ? "Predict on World" : undefined} className="ml-auto" />}
        </div>
      </div>
    </article>
  );
}
