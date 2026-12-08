// The animated Read strip shared by the wallet and perps pages: a teal title block on the left third, a five-step
// pipeline that fills in, and a compact result card on the right. Same rhythm as the market page's Tell Read.
import { ArrowUpRight, Lock } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useLocation } from "react-router";
import { useAuth } from "../lib/auth";
import { Link as PipeLink, Node, STEP, T0, useElapsed, type State } from "./TellRead";

export interface ReadStep { icon: ComponentType<{ className?: string; strokeWidth?: number }>; title: string; value: number; fmt: (v: number) => string; sub: string; open: boolean }

export function ReadPipeline({ kicker, title, sentence, working, steps, locked, lockedSentence, lockedLabel, result }: {
  kicker: string; title: string; sentence: ReactNode; working: string; steps: ReadStep[]; locked: boolean; lockedSentence: string; lockedLabel: string;
  result: (ease: number, done: boolean) => ReactNode;
}) {
  const start = (i: number) => T0 + i * STEP; const resultAt = start(steps.length);
  const ms = useElapsed(resultAt + 1100);
  const stateOf = (i: number): State => (ms < start(i) ? "pending" : ms < start(i) + STEP * 0.62 ? "running" : "done");
  const linkK = (i: number) => Math.max(0, Math.min(1, (ms - (start(i) + STEP * 0.62)) / (STEP * 0.38)));
  const done = ms >= resultAt; const k = Math.max(0, Math.min(1, (ms - resultAt) / 700)); const ease = 1 - Math.pow(1 - k, 3);
  const openSignIn = useAuth((x) => x.openSignIn); const loc = useLocation();
  return (
    <section className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-surface">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_0%_50%,rgba(45,212,191,0.06),transparent_40%)]" />
      <div className="relative grid lg:grid-cols-3">
        <div className="flex flex-col justify-center border-b border-white/[0.06] px-7 py-5 lg:border-b-0 lg:border-r">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-fg-3"><span className={`size-1.5 rounded-full ${done ? "bg-accent/80" : "animate-pulse bg-accent"}`} />{kicker}</div>
          <h2 className="mt-1.5 font-display text-[26px] font-semibold leading-none tracking-tight text-accent">{title}</h2>
          <div className="mt-2.5 line-clamp-2 text-[11.5px] leading-snug text-fg-3">{locked ? lockedSentence : done ? sentence : working}</div>
        </div>
        <div className="flex flex-col gap-4 px-5 py-4 lg:col-span-2 xl:flex-row xl:items-center">
          <ol className="flex min-w-0 flex-1 items-start">
            {steps.map((st, i) => {
              const s = stateOf(i); const kk = s === "done" ? 1 : s === "running" ? Math.min(1, (ms - start(i)) / (STEP * 0.62)) : 0;
              return (
                <li key={st.title} className="flex min-w-0 flex-1 flex-col items-center text-center">
                  <div className="flex w-full items-center">
                    <div className={`flex flex-1 ${i === 0 ? "invisible" : ""}`}><PipeLink k={i === 0 ? 0 : Math.max(0, linkK(i - 1) * 2 - 1)} /></div>
                    <Node icon={st.open ? st.icon : Lock} state={s} />
                    <div className="flex flex-1"><PipeLink k={i === steps.length - 1 ? linkK(i) : Math.min(1, linkK(i) * 2)} /></div>
                  </div>
                  <div className={`mt-2 text-[10px] font-medium uppercase tracking-[0.14em] ${s === "pending" ? "text-fg-3/40" : "text-fg-3"}`}>{st.title}</div>
                  {!st.open ? <div className="mt-1 h-4 w-14 rounded bg-surface-3/70" />
                    : <div className={`num mt-0.5 max-w-full truncate px-1 text-[15px] font-semibold leading-tight ${s === "pending" ? "text-fg-3/25" : "text-fg"}`}>{s === "pending" ? "—" : st.fmt(st.value * kk)}</div>}
                  <div className={`mt-0.5 max-w-full truncate px-1 text-[10.5px] text-fg-3/80 transition-opacity duration-500 ${s === "done" && st.open ? "opacity-100" : "opacity-0"}`}>{st.sub}</div>
                </li>
              );
            })}
          </ol>
          <div className={`w-full shrink-0 rounded-xl border px-3.5 py-3 transition-colors duration-700 xl:w-[250px] ${done ? "border-accent/20 bg-white/[0.02]" : "border-white/[0.05]"}`}>
            {locked ? (
              <div className="flex items-center gap-3">
                <div className="grid size-12 place-items-center rounded-full border border-white/10"><Lock className="size-4 text-fg-3" /></div>
                <div><div className="text-[10px] font-medium uppercase tracking-[0.16em] text-fg-3">{lockedLabel}</div>
                  <button onClick={() => openSignIn(`${loc.pathname}${loc.search}`)} className="mt-1 inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">Sign in to see it <ArrowUpRight className="size-3.5" /></button></div>
              </div>
            ) : <div data-demo="read-result" className={`transition-opacity duration-500 ${done ? "opacity-100" : "opacity-40"}`}>{result(ease, done)}</div>}
          </div>
        </div>
      </div>
    </section>
  );
}
