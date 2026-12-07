// Small shared UI pieces. Colour grammar: teal = tell, blue = YES, red = NO, amber = heat, grey = crowd.
import { AlertTriangle, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { CATEGORY_LABEL, TYPE_LABEL, VENUE_LABEL } from "../lib/format";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-xl border border-line bg-surface ${className}`}>{children}</section>;
}

/** Card header: the title states the takeaway, the hint says how to read it. */
export function CardHead({ title, hint, right }: { title: ReactNode; hint?: ReactNode; right?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="font-display text-[15px] font-semibold tracking-tight text-fg">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-fg-3">{hint}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </header>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skeleton rounded-md ${className}`} />;
}

export function SkeletonRows({ n = 6, h = "h-10" }: { n?: number; h?: string }) {
  return <div className="space-y-2 p-4" role="status" aria-label="Loading">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className={h} />)}</div>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <p className="font-medium text-fg-2">{title}</p>
      {children && <p className="max-w-md text-sm text-fg-3">{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <AlertTriangle aria-hidden className="size-5 text-crit" />
      <p className="font-medium text-fg-2">Couldn't load this</p>
      <p className="text-sm text-fg-3">{(error as Error)?.message ?? "Unknown error"}</p>
      {retry && (
        <button onClick={retry} className="mt-1 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line-2 px-3 text-sm text-fg-2 hover:bg-surface-2">
          <RefreshCw aria-hidden className="size-3.5" /> Try again
        </button>
      )}
    </div>
  );
}

export function VenueChip({ venue }: { venue: string | null | undefined }) {
  if (!venue) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11px] font-medium text-fg-2">
      <span aria-hidden className={`size-1.5 rounded-full ${venue === "world" ? "bg-accent" : "bg-fg-3"}`} />
      {VENUE_LABEL[venue] ?? venue}
    </span>
  );
}

export function CategoryChip({ category }: { category: string | null | undefined }) {
  if (!category) return null;
  return <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] text-fg-2">{CATEGORY_LABEL[category] ?? category}</span>;
}

export function TypeChip({ type }: { type: string }) {
  return <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">{TYPE_LABEL[type] ?? type}</span>;
}

export function SideTag({ side, label }: { side: string | null | undefined; label?: string }) {
  if (!side) return null;
  const yes = side === "YES";
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${yes ? "bg-yes/15 text-yes" : side === "NO" ? "bg-no/15 text-no" : "bg-surface-2 text-fg-2"}`}>{label ?? side}</span>;
}

/** Score badge: amber heat ring whose fill tracks the score. */
export function ScoreBadge({ score, size = 40 }: { score: number; size?: number }) {
  const r = size / 2 - 3; const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`Score ${score} out of 100`} role="img">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={3} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={score >= 70 ? "var(--heat-3)" : score >= 50 ? "var(--heat-2)" : "var(--ctx)"}
          strokeWidth={3} strokeDasharray={`${(c * Math.min(100, score)) / 100} ${c}`} strokeLinecap="round" />
      </svg>
      <span className="num absolute inset-0 flex items-center justify-center text-[13px] font-semibold text-fg">{score}</span>
    </div>
  );
}

export function Stat({ label, value, sub, className = "" }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-xs text-fg-3">{label}</div>
      <div className="num mt-0.5 text-lg font-semibold text-fg">{value}</div>
      {sub && <div className="text-xs text-fg-3">{sub}</div>}
    </div>
  );
}

/** Segmented control. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }>; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={`min-h-8 rounded-md px-2.5 text-xs font-medium transition-colors ${value === o.value ? "bg-surface text-fg shadow-sm" : "text-fg-3 hover:text-fg-2"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function MarketLink({ id, children, className = "" }: { id: string; children: ReactNode; className?: string }) {
  return <Link to={`/m/${encodeURIComponent(id)}`} className={`hover:text-accent hover:underline underline-offset-2 ${className}`}>{children}</Link>;
}

export function PageTitle({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">{title}</h1>
        {sub && <p className="mt-1 text-sm text-fg-3">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
