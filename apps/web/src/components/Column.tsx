// A self-contained column for side-by-side pages (Markets, Signals, Leaderboard): its own header, filters and scrolling,
// vertical and horizontal, so prediction markets and perps sit next to each other.
import type { ComponentType, ReactNode } from "react";

export function Column({ icon: Icon, logos, title, sub, filters, children, note }: {
  icon?: ComponentType<{ className?: string }>; logos?: string[]; title: string; sub?: ReactNode; filters?: ReactNode; children: ReactNode; note?: ReactNode;
}) {
  const BASE = import.meta.env.BASE_URL;
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-surface" style={{ height: "calc(100vh - 168px)", minHeight: 560 }}>
      <header className="border-b border-white/[0.05] px-4 pb-3 pt-3.5">
        <div className="flex items-center gap-2.5">
          {logos?.length ? <span className="flex">{logos.map((l, i) => <img key={l} src={`${BASE}brand/sources/${l}.png`} alt="" className={`size-6 rounded-full ring-2 ring-surface ${i ? "-ml-1.5" : ""}`} />)}</span>
            : Icon ? <span className="grid size-7 place-items-center rounded-lg border border-accent/30 bg-accent/10 text-accent"><Icon className="size-4" /></span> : null}
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-tight text-fg">{title}</h2>
            {sub && <div className="truncate text-[11.5px] text-fg-3">{sub}</div>}
          </div>
        </div>
        {filters && <div className="mt-3 flex flex-wrap items-center gap-2">{filters}</div>}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      {note && <div className="border-t border-white/[0.05] px-4 py-2 text-[11px] text-fg-3">{note}</div>}
    </section>
  );
}
