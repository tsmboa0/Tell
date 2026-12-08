// "Here's the tell": Tell's read of the whole market, built in five steps across every outcome (trades, wallets, flow,
// signals, models), ending in the signal strength of the outcome Tell selects. Every number is the server's real
// result; the animation only paces the reveal. Plays once per market. Deliberately quiet: small nodes, short words.
import { ArrowUpRight, BrainCircuit, Check, Fingerprint, Lock, Radar, ScanSearch, ShieldAlert, ShieldCheck, Waves } from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { useLocation } from "react-router";
import { useAuth } from "../lib/auth";
import { cents, int, usd } from "../lib/format";
import { Gauge, RemoteImg, WorldButton } from "./bits";
import type { MarketIntel } from "./types";

export const STEP = 560;            // ms per step
export const T0 = 300;              // ms before the first step starts
export type State = "pending" | "running" | "done";
type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;

export function useElapsed(total: number): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setMs(1e9); return; }
    const t0 = performance.now(); let raf = 0;
    const tick = (n: number) => { const e = n - t0; setMs(e); if (e < total) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [total]);
  return ms;
}

/** A pipeline node: a small glass disc with an icon; a thin spinning arc while running, a quiet teal ring when done. */
export function Node({ icon: I, state }: { icon: Icon; state: State }) {
  return (
    <div className="relative size-10 shrink-0">
      <div className={`absolute inset-0 rounded-full ${state === "running" ? "animate-spin [animation-duration:1s]" : ""}`}
        style={{ background: state === "running" ? "conic-gradient(from 0deg, transparent 0deg, rgba(45,212,191,0.55) 300deg, transparent 360deg)"
          : state === "done" ? "linear-gradient(135deg, rgba(94,234,212,0.55), rgba(15,118,110,0.35))" : "rgba(255,255,255,0.07)" }} />
      <div className="absolute inset-px grid place-items-center rounded-full bg-[#0d131b]">
        <I className={`size-4 transition-colors duration-300 ${state === "pending" ? "text-fg-3/35" : state === "running" ? "text-accent/80" : "text-accent/90"}`} strokeWidth={1.75} />
      </div>
      {state === "done" && (
        <span className="pop-in absolute -bottom-px -right-px grid size-3.5 place-items-center rounded-full bg-accent/90 text-[#06231f] ring-2 ring-[#0d131b]">
          <Check className="size-2.5" strokeWidth={4} />
        </span>
      )}
    </div>
  );
}

/** Half a link between nodes: a hairline that fills, with a soft head travelling along it. */
export function Link({ k }: { k: number }) {
  return (
    <div className="relative h-px flex-1 bg-white/[0.07]" aria-hidden>
      <div className="absolute inset-y-0 left-0 bg-accent/55" style={{ width: `${k * 100}%` }} />
      {k > 0 && k < 1 && <span className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_8px_2px_rgba(45,212,191,0.45)]" style={{ left: `${k * 100}%` }} />}
    </div>
  );
}

export const CONF = {
  high: { label: "High confidence", cls: "bg-accent/15 text-accent ring-1 ring-accent/35", icon: ShieldCheck },
  medium: { label: "Medium confidence", cls: "bg-[#60a5fa]/12 text-[#93c5fd] ring-1 ring-[#60a5fa]/30", icon: ShieldCheck },
  low: { label: "Low confidence", cls: "bg-heat-2/12 text-heat-2 ring-1 ring-heat-2/30", icon: ShieldAlert },
} as const;

export function TellRead({ d, focus, onFocus, locked }: { d: MarketIntel; focus: string; onFocus: (id: string) => void; locked: boolean }) {
  const e = d.event; const n = d.outcomes.length;
  const pick = d.outcomes.find((o) => o.id === d.headline) ?? d.outcomes[0]!;
  const r = pick.read;
  // the field behind the pick: the next strongest reads (market-wide view, per-outcome detail one click away)
  const runners = d.outcomes.filter((o) => o.id !== pick.id && o.read && o.read.score >= 35 && o.read.dir).sort((a, b) => b.read!.score - a.read!.score).slice(0, 2);
  const tradeSignals = d.outcomes.reduce((a, o) => a + (o.trade_signals ?? 0), 0);
  const steps: Array<{ icon: Icon; title: string; value: number; fmt: (v: number) => string; sub: string }> = [
    { icon: ScanSearch, title: "Trades", value: e.trades, fmt: (v) => int(v), sub: `${usd(e.volume)} · ${n} outcome${n === 1 ? "" : "s"}` },
    { icon: Fingerprint, title: "Wallets", value: d.tiles.skilled_wallets, fmt: (v) => int(v), sub: "skilled positions" },
    { icon: Waves, title: "Flow", value: d.tiles.outsized_7d, fmt: (v) => usd(v), sub: "outsized · 7d" },
    { icon: Radar, title: "Signals", value: d.tiles.signals_14d, fmt: (v) => int(v), sub: `${tradeSignals} trade · 14d` },
    { icon: BrainCircuit, title: "Models", value: n, fmt: (v) => int(v), sub: "scored · v1 rules" },
  ];
  const start = (i: number) => T0 + i * STEP;
  const resultAt = start(steps.length);
  const ms = useElapsed(resultAt + 1100);
  const stateOf = (i: number): State => (ms < start(i) ? "pending" : ms < start(i) + STEP * 0.62 ? "running" : "done");
  const linkK = (i: number) => Math.max(0, Math.min(1, (ms - (start(i) + STEP * 0.62)) / (STEP * 0.38)));
  const doneAll = ms >= resultAt;
  const k = Math.max(0, Math.min(1, (ms - resultAt) / 700)); const ease = 1 - Math.pow(1 - k, 3);
  const clear = !!r?.dir && (r?.score ?? 0) >= 35;
  const verdict = !r ? "" : !clear ? "No clear read" : e.multi ? (r.dir === "YES" ? `Leans ${pick.name}` : `Against ${pick.name}`) : `Leans ${r.dir}`;
  const conf = r ? CONF[r.confidence] : CONF.low;
  const openSignIn = useAuth((x) => x.openSignIn); const loc = useLocation();

  return (
    <section className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-surface">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_0%_50%,rgba(45,212,191,0.06),transparent_40%)]" />
      <div className="relative grid lg:grid-cols-3">
        {/* left third: the headline */}
        <div className="flex flex-col justify-center border-b border-white/[0.06] px-7 py-5 lg:border-b-0 lg:border-r">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-fg-3">
            <span className={`size-1.5 rounded-full ${doneAll ? "bg-accent/80" : "animate-pulse bg-accent"}`} />Tell Read
          </div>
          <h2 className="mt-1.5 font-display text-[26px] font-semibold leading-none tracking-tight text-accent">Here's the tell</h2>
          <div className="mt-2.5 flex items-center gap-1.5 text-[11.5px] text-fg-3">
            {doneAll ? <><Check className="size-3 text-accent/80" strokeWidth={3} />Read {n} outcome{n === 1 ? "" : "s"}</>
              : <><span className="size-2.5 animate-spin rounded-full border border-accent/25 border-t-accent" />Reading {n} outcome{n === 1 ? "" : "s"}…</>}
          </div>
        </div>

        {/* right two thirds: the pipeline, ending in the result */}
        <div className="flex flex-col gap-4 px-5 py-4 lg:col-span-2 xl:flex-row xl:items-center">
          <ol className="flex min-w-0 flex-1 items-start">
            {steps.map((st, i) => {
              const s = stateOf(i); const kk = s === "done" ? 1 : s === "running" ? Math.min(1, (ms - start(i)) / (STEP * 0.62)) : 0;
              return (
                <li key={st.title} className="flex min-w-0 flex-1 flex-col items-center text-center">
                  <div className="flex w-full items-center">
                    {/* each connection is two halves (this node's right, the next node's left), filled one after the other */}
                    <div className={`flex flex-1 ${i === 0 ? "invisible" : ""}`}><Link k={i === 0 ? 0 : Math.max(0, linkK(i - 1) * 2 - 1)} /></div>
                    <Node icon={st.icon} state={s} />
                    <div className="flex flex-1"><Link k={i === steps.length - 1 ? linkK(i) : Math.min(1, linkK(i) * 2)} /></div>
                  </div>
                  <div className={`mt-2 text-[10px] font-medium uppercase tracking-[0.14em] ${s === "pending" ? "text-fg-3/40" : "text-fg-3"}`}>{st.title}</div>
                  <div className={`num mt-0.5 text-[15px] font-semibold leading-tight ${s === "pending" ? "text-fg-3/25" : "text-fg"}`}>{s === "pending" ? "—" : st.fmt(st.value * kk)}</div>
                  <div className={`mt-0.5 truncate px-1 text-[10.5px] text-fg-3/80 transition-opacity duration-500 ${s === "done" ? "opacity-100" : "opacity-0"}`}>{st.sub}</div>
                </li>
              );
            })}
          </ol>

          {/* the destination: signal strength of the outcome Tell selects */}
          <div data-demo="read-result" className={`w-full shrink-0 rounded-xl border px-3.5 py-3 transition-colors duration-700 xl:w-[250px] ${doneAll ? "border-accent/20 bg-white/[0.02]" : "border-white/[0.05]"}`}>
            {locked ? (
              <div className="flex items-center gap-3">
                <div className="grid size-12 place-items-center rounded-full border border-white/10"><Lock className="size-4 text-fg-3" /></div>
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-[0.16em] text-fg-3">Signal strength</div>
                  <button onClick={() => openSignIn(`${loc.pathname}${loc.search}`)} className="mt-1 inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">Sign in to see it <ArrowUpRight className="size-3.5" /></button>
                </div>
              </div>
            ) : r ? (
              <div className={`flex items-center gap-3 transition-opacity duration-500 ${doneAll ? "opacity-100" : "opacity-40"}`}>
                <Gauge score={Math.round((r.score ?? 0) * ease)} size={64} muted={!clear} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <RemoteImg src={pick.image ?? e.image} alt={pick.name} className="size-4 shrink-0 rounded-full" />
                    <span className="truncate text-[11px] text-fg-3">{e.multi ? pick.name : "YES"} · <span className="num">{cents(pick.price)}</span></span>
                  </div>
                  <div className={`mt-0.5 truncate text-[14px] font-semibold ${!doneAll ? "text-fg-3" : clear ? (r.dir === "YES" ? "text-yes" : "text-no") : "text-fg"}`}>{doneAll ? verdict : "Reading…"}</div>
                  {doneAll && (
                    <div className="pop-in mt-1 flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${conf.cls}`}><conf.icon className="size-3" />{conf.label}</span>
                      {!locked && clear && pick.world && pick.world.status !== "none" && <WorldButton link={pick.world} size="chip" label="Predict" />}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
            {!locked && doneAll && e.multi && (runners.length > 0 || pick.id !== focus) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-white/[0.05] pt-2 text-[10.5px]">
                {runners.map((o) => (
                  <button key={o.id} onClick={() => onFocus(o.id)} className="inline-flex items-center gap-1 rounded-full bg-white/[0.03] py-0.5 pl-0.5 pr-1.5 text-fg-3 hover:text-fg">
                    <RemoteImg src={o.image} alt={o.name} className="size-3.5 rounded-full" /><span className="max-w-[70px] truncate">{o.name}</span><span className="num text-accent/80">{o.read!.score}</span>
                  </button>
                ))}
                {pick.id !== focus && <button onClick={() => onFocus(pick.id)} className="ml-auto inline-flex items-center gap-0.5 text-accent/80 hover:text-accent">Focus <ArrowUpRight className="size-3" /></button>}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
