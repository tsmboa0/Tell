// Product tour: a short demo built in code (not a video) inside a browser frame. Four scenes play while the section is
// on screen: search a market -> the market page assembles and one trade lights up -> the signal explains itself ->
// the proof checks pass on Solana. Chips under the frame show progress and jump to a scene.
// The scene content mirrors a real signal Tell fired on 2026-12-06 (Jaguars vs. Bears O/U).
import { Check, Search, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { reducedMotion, SectionHead, useInView } from "./common";

const SCENES = [
  { id: "search", label: "Search any market or wallet", ms: 4200 },
  { id: "market", label: "See who moved the price", ms: 5200 },
  { id: "signal", label: "Read why it matters", ms: 5200 },
  { id: "proof", label: "Verify it on Solana", ms: 4800 },
] as const;

function useTyped(text: string, on: boolean, speed = 70) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) { setN(0); return; }
    if (reducedMotion()) { setN(text.length); return; }
    setN(0); const t = setInterval(() => setN((x) => (x >= text.length ? x : x + 1)), speed);
    return () => clearInterval(t);
  }, [on, text, speed]);
  return text.slice(0, n);
}

/** Toggles true shortly after `on` becomes true (for staged entrances). */
function useLater(on: boolean, ms: number) {
  const [v, setV] = useState(false);
  useEffect(() => { if (!on) { setV(false); return; } const t = setTimeout(() => setV(true), reducedMotion() ? 0 : ms); return () => clearTimeout(t); }, [on, ms]);
  return v;
}

function SceneSearch({ on }: { on: boolean }) {
  const q = useTyped("jaguars", on, 110);
  const results = useLater(on, 1100);
  const pick = useLater(on, 2900);
  const rows = [
    ["Jaguars vs. Bears: O/U 42.5", "Polymarket", "$20.3k · 2h left"],
    ["Will the Jaguars make the playoffs?", "Polymarket", "$1.4M"],
    ["Jaguars vs. Bears", "World", "$86.2k"],
  ];
  return (
    <div className="flex h-full items-start justify-center pt-[9%]">
      <div className={`w-[520px] rounded-xl border border-line-2 bg-surface shadow-2xl transition duration-500 ${on ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"}`}>
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3.5">
          <Search className="size-4 text-fg-3" aria-hidden />
          <span className="text-[14px] text-fg">{q}<span className="ml-px inline-block h-4 w-px translate-y-0.5 animate-pulse bg-accent" /></span>
          <kbd className="ml-auto rounded border border-line px-1.5 text-[10px] text-fg-3">⌘K</kbd>
        </div>
        <ul className="p-1.5">
          {rows.map(([title, venue, meta], i) => (
            <li key={title} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition duration-300 ${results ? "opacity-100" : "opacity-0"} ${pick && i === 0 ? "bg-accent-soft" : ""}`} style={{ transitionDelay: `${i * 90}ms` }}>
              <span className="w-14 font-mono text-[10px] uppercase tracking-wider text-fg-3">market</span>
              <span className={`flex-1 ${pick && i === 0 ? "text-accent" : "text-fg"}`}>{title}</span>
              <span className="text-[11px] text-fg-3">{venue} · {meta}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// a small, plausible price path with trades; one big trade (the tell) near the end
const PATH = [0.49, 0.49, 0.5, 0.49, 0.48, 0.49, 0.5, 0.5, 0.49, 0.5, 0.5, 0.51, 0.5, 0.5, 0.52, 0.55, 0.56, 0.56, 0.57, 0.56];
const BUBBLES = [[2, 0.49, 6, 1], [4, 0.48, 4, 0], [6, 0.5, 9, 1], [8, 0.49, 5, 0], [9, 0.5, 7, 1], [11, 0.51, 4, 0], [12, 0.5, 6, 1], [13, 0.5, 5, 0], [15, 0.55, 26, 1], [16, 0.56, 8, 1], [17, 0.56, 6, 0], [18, 0.57, 9, 1]] as const;

function SceneMarket({ on }: { on: boolean }) {
  const filled = useLater(on, 500);
  const drawn = useLater(on, 900);
  const tell = useLater(on, 3200);
  const W = 760, H = 250, x = (i: number) => 30 + (i / (PATH.length - 1)) * (W - 60), y = (p: number) => H - 30 - ((p - 0.45) / 0.15) * (H - 60);
  const d = PATH.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  return (
    <div className={`h-full p-7 transition duration-500 ${on ? "opacity-100" : "opacity-0"}`}>
      <div className="flex items-end justify-between">
        <div>
          <div className="flex gap-1.5">{["Polymarket", "Sports", "ends in 2h"].map((c) => <span key={c} className="rounded-md border border-line px-1.5 py-0.5 text-[10px] text-fg-3">{c}</span>)}</div>
          {filled ? <h3 className="mt-2 font-display text-[22px] tracking-[-0.02em] text-fg">Jaguars vs. Bears: O/U 42.5</h3> : <div className="skeleton mt-3 h-6 w-80 rounded" />}
        </div>
        <div className="text-right"><div className="text-[10px] text-fg-3">YES price</div>{filled ? <div className="num font-display text-[30px] text-yes">56¢</div> : <div className="skeleton mt-1 h-8 w-16 rounded" />}</div>
      </div>
      <div className="mt-4 grid grid-cols-4 gap-3 border-y border-line py-3">
        {[["Volume", "$20.3k"], ["Trades", "28"], ["Wallets", "16"], ["Usual large trade", "$1,324"]].map(([k, v]) => (
          <div key={k}><div className="text-[10px] text-fg-3">{k}</div>{filled ? <div className="num text-[15px] text-fg">{v}</div> : <div className="skeleton mt-1 h-4 w-14 rounded" />}</div>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" aria-hidden>
        {[0.45, 0.5, 0.55, 0.6].map((p) => <line key={p} x1={30} x2={W - 30} y1={y(p)} y2={y(p)} stroke="var(--line)" strokeDasharray="2 5" />)}
        <path d={d} fill="none" stroke="var(--fg-2)" strokeWidth={1.6} pathLength={1} strokeDasharray="1" strokeDashoffset={drawn ? 0 : 1} style={{ transition: "stroke-dashoffset 1.6s ease-out" }} />
        {BUBBLES.map(([i, p, r, yes], k) => {
          const big = r > 20;
          return (
            <g key={k} style={{ transformOrigin: `${x(i)}px ${y(p)}px`, transform: `scale(${drawn ? 1 : 0})`, transition: `transform 400ms cubic-bezier(.3,1.5,.6,1) ${600 + k * 110}ms` }}>
              <circle cx={x(i)} cy={y(p)} r={r} fill={big && tell ? "var(--accent)" : yes ? "var(--yes)" : "var(--no)"} fillOpacity={big && tell ? 0.35 : 0.25}
                stroke={big && tell ? "var(--accent)" : yes ? "var(--yes)" : "var(--no)"} strokeWidth={big && tell ? 2 : 1} style={{ transition: "all 500ms" }} />
              {big && tell && <circle cx={x(i)} cy={y(p)} r={r + 10} fill="none" stroke="var(--accent)" strokeOpacity={0.5} className="animate-ping" style={{ transformOrigin: `${x(i)}px ${y(p)}px` }} />}
            </g>
          );
        })}
        {tell && <g><line x1={x(15)} x2={x(15)} y1={18} y2={H - 30} stroke="var(--accent)" strokeDasharray="3 3" strokeOpacity={0.6} /><text x={x(15) + 8} y={26} className="fill-accent text-[11px]">$14k Over at 50¢ · 463x its usual bet</text></g>}
      </svg>
    </div>
  );
}

const REASONS = [["Size vs the market's usual large trade", 13.6, 25], ["Far bigger than this wallet's usual bet", 20, 20], ["Close to resolution", 9.7, 10], ["Outcomes in this category can be known early", 7.5, 15], ["Funded shortly before by a skilled wallet", 0, 25]] as const;

function SceneSignal({ on }: { on: boolean }) {
  const go = useLater(on, 350);
  const score = 51, c = 2 * Math.PI * 26;
  return (
    <div className={`grid h-full grid-cols-[1.1fr_1fr] gap-6 p-7 transition duration-500 ${on ? "scale-100 opacity-100" : "scale-[1.04] opacity-0"}`}>
      <div className="rounded-xl border border-line bg-surface-2/40 p-5">
        <div className="flex items-center gap-2"><span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">Unusual flow</span><span className="text-[10px] text-fg-3">Polymarket · Sports · 2m ago</span></div>
        <div className="mt-4 flex items-start gap-4">
          <svg width={64} height={64} className="shrink-0 -rotate-90" aria-hidden>
            <circle cx={32} cy={32} r={26} fill="none" stroke="var(--surface-3)" strokeWidth={4} />
            <circle cx={32} cy={32} r={26} fill="none" stroke="var(--heat-2)" strokeWidth={4} strokeLinecap="round" strokeDasharray={`${go ? (c * score) / 100 : 0} ${c}`} style={{ transition: "stroke-dasharray 1.2s ease-out" }} />
          </svg>
          <p className="font-display text-[17px] leading-snug text-fg">A wallet bought <span className="text-accent">$14k of Over</span> on "Jaguars vs. Bears: O/U 42.5" at 50¢. That's 11.3x this market's usual large trade and 463x its own usual bet, 2h before it resolves.</p>
        </div>
        <div className="mt-5 flex items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-[12px]">
          <span className="size-5 rounded-full bg-[conic-gradient(from_90deg,#a78bfa,#60a5fa,#2dd4bf,#a78bfa)] opacity-80" />
          <span className="num text-fg-2">0x0d6a…aa98</span><span className="text-fg-3">· 59 trades · median bet $30</span>
          <span className="ml-auto text-fg-3">first seen 2h ago</span>
        </div>
      </div>
      <div className="p-1">
        <div className="mb-3 text-[13px] text-fg">Why it scored 51</div>
        <ul className="space-y-3">
          {REASONS.map(([label, pts, max], i) => (
            <li key={label}>
              <div className="mb-1 flex justify-between text-[12px]"><span className={pts ? "text-fg-2" : "text-fg-3"}>{label}</span><span className="num text-fg-3">{pts} / {max}</span></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-heat-2" style={{ width: go ? `${(pts / max) * 100}%` : 0, transition: `width 900ms ease-out ${200 + i * 140}ms` }} /></div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function SceneProof({ on }: { on: boolean }) {
  const steps = [
    ["Payload hashes to the committed leaf", "sha256 = 45ea8fa023d3bb0a…"],
    ["Merkle proof rebuilds the batch root", "root = 741acdeb0c839233…"],
    ["Root is in the Solana memo transaction", "slot 530,152,291 · 15:46:11 UTC"],
  ];
  const s1 = useLater(on, 700), s2 = useLater(on, 1500), s3 = useLater(on, 2300), done = useLater(on, 3000);
  const ok = [s1, s2, s3];
  return (
    <div className={`flex h-full items-center justify-center transition duration-500 ${on ? "opacity-100" : "opacity-0"}`}>
      <div className="w-[520px]">
        <div className="mb-5 flex items-center gap-2 text-[13px] text-fg"><ShieldCheck className="size-4 text-accent" aria-hidden />Verifying S-45EA8FA023 in your browser</div>
        <ol className="space-y-4">
          {steps.map(([label, detail], i) => (
            <li key={label} className="flex gap-3">
              <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border transition duration-300 ${ok[i] ? "border-good bg-good/15 text-good" : "border-line-2 text-transparent"}`}><Check className="size-3" aria-hidden /></span>
              <div><div className={`text-[14px] transition ${ok[i] ? "text-fg" : "text-fg-3"}`}>{label}</div><div className={`num text-[11.5px] text-fg-3 transition duration-500 ${ok[i] ? "opacity-100" : "opacity-0"}`}>{detail}</div></div>
            </li>
          ))}
        </ol>
        <div className={`mt-6 rounded-lg border border-accent/25 bg-accent-soft px-4 py-3 text-[13px] text-accent transition duration-500 ${done ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}>
          Verified. This signal existed, exactly as shown, 1 second after it fired, and before the market resolved.
        </div>
      </div>
    </div>
  );
}

/** Progress fill: mounts empty, then animates to full over `ms` (so each scene restarts its bar). */
function Fill({ state, ms }: { state: "idle" | "run" | "done"; ms: number }) {
  const [w, setW] = useState(state === "done" ? 100 : 0);
  useEffect(() => { if (state !== "run") return; const r = requestAnimationFrame(() => setW(100)); return () => cancelAnimationFrame(r); }, [state]);
  return <div className="h-full bg-accent" style={{ width: `${state === "done" ? 100 : w}%`, transition: state === "run" ? `width ${ms}ms linear` : "none" }} />;
}

export function Tour() {
  const [ref, inView] = useInView<HTMLDivElement>(true, 0.35);
  const [i, setI] = useState(0);
  const [started, setStarted] = useState(0);
  useEffect(() => {
    if (!inView) return;
    setStarted(Date.now());
    const t = setTimeout(() => setI((x) => (x + 1) % SCENES.length), SCENES[i]!.ms);
    return () => clearTimeout(t);
  }, [i, inView]);
  const scene = SCENES[i]!.id;
  return (
    <section id="product" className="mx-auto max-w-[1240px] px-8 py-28">
      <SectionHead center eyebrow="The whole story" title={<>From a wall of trades to <span className="text-accent">the one that matters.</span></>}
        sub="Tell reads every trade, knows the wallet behind it, and explains the few that look informed, in plain English, with proof you can check yourself." />
      <div ref={ref} className="relative">
        <div aria-hidden className="pointer-events-none absolute -inset-x-20 -top-10 bottom-0 bg-[radial-gradient(ellipse_at_50%_30%,color-mix(in_oklab,var(--accent)_10%,transparent),transparent_60%)]" />
        <div className="relative overflow-hidden rounded-2xl border border-line-2 bg-bg shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]">
          <div className="flex items-center gap-2 border-b border-line bg-surface/60 px-4 py-3">
            <span className="flex gap-1.5">{[0, 1, 2].map((k) => <span key={k} className="size-2.5 rounded-full bg-surface-3" />)}</span>
            <span className="mx-auto rounded-md bg-surface-2 px-3 py-1 font-mono text-[11px] text-fg-3">tell / {scene === "search" ? "search" : scene === "proof" ? "signals/S-45EA8FA023/verify" : scene === "signal" ? "signals/S-45EA8FA023" : "markets/jaguars-bears-ou-42-5"}</span>
          </div>
          <div className="relative h-[560px]">
            {SCENES.map((s) => (
              <div key={s.id} className={`absolute inset-0 transition-opacity duration-500 ${scene === s.id ? "opacity-100" : "pointer-events-none opacity-0"}`}>
                {s.id === "search" && <SceneSearch on={inView && scene === "search"} />}
                {s.id === "market" && <SceneMarket on={inView && scene === "market"} />}
                {s.id === "signal" && <SceneSignal on={inView && scene === "signal"} />}
                {s.id === "proof" && <SceneProof on={inView && scene === "proof"} />}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-6 grid grid-cols-4 gap-3">
          {SCENES.map((s, k) => (
            <button key={s.id} onClick={() => setI(k)} className="group text-left" aria-current={k === i}>
              <div className="h-0.5 overflow-hidden rounded-full bg-line">
                <Fill key={`${k}-${i}-${started}`} state={k < i ? "done" : k === i && inView ? "run" : "idle"} ms={s.ms} />
              </div>
              <div className={`mt-2.5 text-[13px] transition ${k === i ? "text-fg" : "text-fg-3 group-hover:text-fg-2"}`}>{s.label}</div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
