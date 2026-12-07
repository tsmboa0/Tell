// Homepage demo: the hero search types a market, then the real market page plays inside a browser frame, laid out at
// desktop width, scaled down, and scrolling itself: the Tell Read, who's positioned, smart money and the models.
// The UI is the product's own (MarketView); the data is illustrative (demoMarket.ts) and labelled as such.
import { Search } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MarketView } from "../../intel/MarketIntel";
import { DEMO_IMAGE, DEMO_MARKET } from "../demoMarket";
import { reducedMotion, SectionHead, useInView } from "./common";

const BASE = import.meta.env.BASE_URL;
const SCENES = [
  { id: "search", label: "Search any market", ms: 3900 },
  { id: "tell", label: "Here's the tell", ms: 5600 },
  { id: "map", label: "Who's positioned", ms: 4900 },
  { id: "charts", label: "Smart money and the models", ms: 5300 },
] as const;
type SceneId = (typeof SCENES)[number]["id"];
const VW = 1440;                 // the page is laid out at this width, then scaled to fit the frame
const FRAME_H = 480;
const noop = () => {};

function useTyped(text: string, on: boolean, speed = 110) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) { setN(0); return; }
    if (reducedMotion()) { setN(text.length); return; }
    setN(0); const t = setInterval(() => setN((x) => (x >= text.length ? x : x + 1)), speed);
    return () => clearInterval(t);
  }, [on, text, speed]);
  return text.slice(0, n);
}
function useLater(on: boolean, ms: number) {
  const [v, setV] = useState(false);
  useEffect(() => { if (!on) { setV(false); return; } const t = setTimeout(() => setV(true), reducedMotion() ? 0 : ms); return () => clearTimeout(t); }, [on, ms]);
  return v;
}
const Hi = ({ text }: { text: string }) => <>{text.split(/(fed|march)/i).map((p, i) => (i % 2 ? <span key={i} className="font-semibold text-accent">{p}</span> : <span key={i}>{p}</span>))}</>;

/** Scene 1: the hero search, typing a market. */
function SearchScene({ on }: { on: boolean }) {
  const q = useTyped("fed march", on, 95);
  const results = useLater(on, 1150);
  const pick = useLater(on, 2550);
  const rows = [["Fed decision in March?", "4 outcomes · $41.8M"], ["How many Fed rate cuts in 2027?", "13 outcomes · $9.6M"], ["Fed decision in January?", "4 outcomes · $27.1M"]];
  return (
    <div className="relative flex h-full flex-col items-center pt-14">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(45,212,191,0.07),transparent_55%)]" />
      <div className="relative font-display text-[28px] tracking-[-0.02em] text-fg">Every market has a <span className="text-accent">tell.</span></div>
      <div className="relative mt-7 w-[540px]">
        <div aria-hidden className="absolute -inset-3 rounded-[22px] border border-accent/40 bg-accent/[0.03] shadow-[0_0_44px_-10px_rgba(45,212,191,0.45),inset_0_0_24px_-12px_rgba(45,212,191,0.35)]" />
        <div className="relative overflow-hidden rounded-[16px] border border-white/[0.08] bg-[#0c1219]">
          <div className="flex h-[50px] items-center gap-3 px-4">
            <Search className="size-4 text-fg-3" aria-hidden />
            <span className="text-[14px] text-fg">{q}<span className="ml-px inline-block h-4 w-px translate-y-0.5 animate-pulse bg-accent" /></span>
          </div>
          <div className="h-px bg-white/[0.06]" />
          <div className={`transition-opacity duration-300 ${results ? "opacity-100" : "opacity-0"}`}>
            <div className="px-4 pb-1 pt-3 font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-3">Markets</div>
            <ul className="px-2 pb-2">
              {rows.map(([title, meta], i) => (
                <li key={title} className={`flex items-center gap-3 rounded-xl px-2.5 py-2 transition duration-300 ${pick && i === 0 ? "bg-white/[0.05]" : ""} ${results ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`} style={{ transitionDelay: `${i * 80}ms` }}>
                  <span className="relative shrink-0"><img src={DEMO_IMAGE} alt="" className="size-8 rounded-[9px]" />
                    <img src={`${BASE}brand/sources/polymarket.png`} alt="" className="absolute -bottom-1 -right-1 size-3.5 rounded-full ring-2 ring-[#0c1219]" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px] text-fg"><Hi text={title!} /></span><span className="text-[11px] text-fg-3">Polymarket · {meta}</span></span>
                  <span className={`text-[11px] ${pick && i === 0 ? "text-accent" : "text-fg-3"}`}>{pick && i === 0 ? "↵ Open" : "Market"}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Scenes 2-4: the market page itself, scaled to the frame and scrolled to each part in turn. */
function PageScene({ run, scene }: { run: number; scene: SceneId }) {
  const outer = useRef<HTMLDivElement>(null); const inner = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.72); const [stops, setStops] = useState({ map: 560, charts: 1260 });
  useLayoutEffect(() => {
    const el = outer.current!; setK(el.clientWidth / VW);
    const ro = new ResizeObserver(([e]) => setK(e!.contentRect.width / VW)); ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => {   // where each part of the page starts: header, read, flow map, charts, models
    const t = setTimeout(() => {
      const kids = [...((inner.current?.firstElementChild as HTMLElement | null)?.children ?? [])] as HTMLElement[];
      if (kids.length >= 4) setStops({ map: kids[2]!.offsetTop - 14, charts: kids[3]!.offsetTop - 14 });
    }, 60);
    return () => clearTimeout(t);
  }, [run]);
  const y = scene === "map" ? stops.map : scene === "charts" ? stops.charts : 0;
  return (
    <div ref={outer} className="absolute inset-0 overflow-hidden">
      <div ref={inner} aria-hidden className="pointer-events-none relative select-none px-6 pt-6"
        style={{ width: VW, transform: `translateY(${-y * k}px) scale(${k})`, transformOrigin: "0 0", transition: reducedMotion() ? "none" : "transform 1.05s cubic-bezier(.45,0,.2,1)" }}>
        <MarketView key={run} d={DEMO_MARKET} locked={false} setFocus={noop} />
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-bg to-transparent" />
    </div>
  );
}

function Fill({ state, ms }: { state: "idle" | "run" | "done"; ms: number }) {
  const [w, setW] = useState(state === "done" ? 100 : 0);
  useEffect(() => { if (state !== "run") return; const r = requestAnimationFrame(() => setW(100)); return () => cancelAnimationFrame(r); }, [state]);
  return <div className="h-full bg-accent" style={{ width: `${state === "done" ? 100 : w}%`, transition: state === "run" ? `width ${ms}ms linear` : "none" }} />;
}

export default function Demo() {
  const [ref, inView] = useInView<HTMLDivElement>(true, 0.3);
  const [i, setI] = useState(0);
  const [run, setRun] = useState(0);        // bumps each time the page opens, so its read plays again
  const [started, setStarted] = useState(0);
  useEffect(() => {
    if (!inView) return;
    setStarted(Date.now());
    const t = setTimeout(() => setI((x) => (x + 1) % SCENES.length), SCENES[i]!.ms);
    return () => clearTimeout(t);
  }, [i, inView]);
  const scene = SCENES[i]!.id;
  useEffect(() => { if (scene === "tell") setRun((r) => r + 1); }, [scene]);
  return (
    <section id="product" className="mx-auto max-w-[1120px] px-8 py-20">
      <SectionHead center small eyebrow="See it work" title={<>From a wall of trades to <span className="text-accent">the one that matters.</span></>}
        sub="Search any market. Tell reads every trade, knows the wallet behind it, and shows you which side the informed money is on." />
      <div ref={ref} className="relative">
        <div aria-hidden className="pointer-events-none absolute -inset-x-16 -top-8 bottom-0 bg-[radial-gradient(ellipse_at_50%_30%,color-mix(in_oklab,var(--accent)_9%,transparent),transparent_60%)]" />
        <div className="relative overflow-hidden rounded-2xl border border-line-2 bg-bg shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]">
          <div className="flex items-center gap-2 border-b border-line bg-surface/60 px-4 py-2.5">
            <span className="flex gap-1.5">{[0, 1, 2].map((x) => <span key={x} className="size-2.5 rounded-full bg-surface-3" />)}</span>
            <span className="mx-auto rounded-md bg-surface-2 px-3 py-1 font-mono text-[11px] text-fg-3">tell / {scene === "search" ? "search" : "m / fed-decision-in-march"}</span>
            <span className="rounded-md border border-white/[0.08] px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-3">Illustrative data</span>
          </div>
          <div className="relative" style={{ height: FRAME_H }}>
            <div className={`absolute inset-0 transition-opacity duration-500 ${scene === "search" ? "opacity-100" : "pointer-events-none opacity-0"}`}>
              <SearchScene on={inView && scene === "search"} />
            </div>
            <div className={`absolute inset-0 transition-opacity duration-500 ${scene !== "search" ? "opacity-100" : "pointer-events-none opacity-0"}`}>
              {inView && scene !== "search" && <PageScene run={run} scene={scene} />}
            </div>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-4 gap-3">
          {SCENES.map((s, k) => (
            <button key={s.id} onClick={() => setI(k)} className="group text-left" aria-current={k === i}>
              <div className="h-0.5 overflow-hidden rounded-full bg-line"><Fill key={`${k}-${i}-${started}`} state={k < i ? "done" : k === i && inView ? "run" : "idle"} ms={s.ms} /></div>
              <div className={`mt-2 text-[12.5px] transition ${k === i ? "text-fg" : "text-fg-3 group-hover:text-fg-2"}`}>{s.label}</div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
