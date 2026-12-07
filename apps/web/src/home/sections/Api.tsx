// API section: a bright band. Endpoints on the left (the active one cycles); on the right a dark terminal types out the
// request and its response. These are the real endpoints an API key opens (see /api-keys); bodies are trimmed examples.
import { ArrowRight, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../../lib/auth";
import { reducedMotion, useInView } from "./common";

const ENDPOINTS: Array<{ path: string; what: string; body: string }> = [
  { path: "/intel/search?q=fed", what: "Markets, perps and wallets for a query", body: `{
  "markets": [
    { "id": "pm:0x8a41…", "title": "Fed Decision in December?", "outcomes": 5,
      "volume": 113400000, "focus": "25 bps cut" }
  ],
  "perps": [],
  "wallets": []
}` },
  { path: "/intel/market/{id}", what: "The read, flow map, signals and models", body: `{
  "event": { "title": "Fed decision in March?", "venue": "polymarket", "volume": 41800000 },
  "headline": "25 bps cut",
  "read": { "score": 78, "dir": "YES", "confidence": "high",
    "sentence": "Skilled and new-wallet money is buying a cut priced at 34¢." },
  "world": { "status": "found", "question": "Will the Fed cut 25 bps in March?" },
  "signals": 6, "skilled_wallets": 512
}` },
  { path: "/intel/wallet/{address}", what: "PnL, skill, positions, signals", body: `{
  "address": "7fQ2…k9Lp", "chain": "Solana",
  "pnl": { "realized": 44512, "unrealized": 105 },
  "read": { "skill_pct": 0.99, "win_rate": 0.39, "edge": 0.52,
    "style": ["politics specialist", "long-shot hunter"] },
  "positions": 5, "entity": { "kind": "funding_family", "size": 9 }
}` },
  { path: "/intel/perp/SOL-PERP", what: "Who's positioned, liquidation map, post-mortems", body: `{
  "price": 60.84, "change_24h": 0.0017, "liq_24h": 5300000,
  "read": { "score": 25, "dir": "short", "confidence": "low" },
  "near_liq": { "long": 2700000, "short": 791000 },
  "postmortems": [{ "day": "2026-12-04", "move": -0.19,
    "sentence": "Skilled money was net selling the day before …" }]
}` },
  { path: "/signals?min_score=70", what: "Signals as they fire, each committed on-chain", body: `{
  "signals": [{
    "id": "S-45EA8FA023", "type": "unusual_flow", "score": 81,
    "sentence": "A wallet bought $14k of Over at 50¢: 463x its usual bet …",
    "world": { "status": "found" },
    "batch_id": 14, "grade": null
  }]
}` },
  { path: "/leaderboard/perps", what: "Perps traders ranked by realized PnL", body: `{
  "traders": [
    { "address": "3ctHN…rtuFr", "pnl": 327000, "win_rate": 0.42,
      "closes": 48211, "top_market": "SOL-PERP", "skill_pct": 0.99 }
  ]
}` },
];

/** Minimal JSON colouring for a dark terminal: keys, strings, numbers. Works on partial (still typing) text. */
function Json({ text }: { text: string }) {
  const parts = text.split(/("(?:[^"\\]|\\.)*"\s*:|"(?:[^"\\]|\\.)*"?|-?\d+\.?\d*)/g);
  return <>{parts.map((p, i) => /^".*"\s*:$/.test(p) ? <span key={i} className="text-[#e6edf3]">{p}</span> : /^"/.test(p) ? <span key={i} className="text-[#5eead4]">{p}</span>
    : /^-?\d/.test(p) ? <span key={i} className="text-[#fbbf24]">{p}</span> : <span key={i} className="text-[#7d8a99]">{p}</span>)}</>;
}

/** Types `text` out in about `ms` (restarts when the text changes). */
function useTyping(text: string, on: boolean, ms: number) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    if (reducedMotion()) { setN(text.length); return; }
    setN(0); const t0 = performance.now(); let raf = 0;
    const step = (now: number) => { const k = Math.min(1, (now - t0) / ms); setN(Math.round(text.length * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [text, on, ms]);
  return text.slice(0, n);
}

export function Api() {
  const [ref, inView] = useInView<HTMLDivElement>(true, 0.3);
  const [i, setI] = useState(0);
  const [pinned, setPinned] = useState(false);
  const user = useAuth((a) => a.user); const openSignIn = useAuth((a) => a.openSignIn); const nav = useNavigate();
  useEffect(() => { if (!inView || pinned) return; const t = setTimeout(() => setI((x) => (x + 1) % ENDPOINTS.length), 4200); return () => clearTimeout(t); }, [i, inView, pinned]);
  const e = ENDPOINTS[i]!;
  const cmd = useTyping(`GET ${e.path}`, inView, 420);
  const body = useTyping(e.body, inView && cmd.length >= `GET ${e.path}`.length, 1100);
  const typing = body.length < e.body.length;
  const getKey = () => (user ? nav("/api-keys") : openSignIn("/api-keys"));
  return (
    <section id="api" className="relative overflow-hidden bg-[#eef2f5] text-[#0b0f14]">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_85%_10%,rgba(45,212,191,0.22),transparent_45%),radial-gradient(ellipse_at_5%_100%,rgba(96,165,250,0.14),transparent_45%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.5] [background-image:linear-gradient(rgba(11,15,20,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(11,15,20,0.05)_1px,transparent_1px)] [background-size:40px_40px] [mask-image:radial-gradient(ellipse_at_center,#000_30%,transparent_75%)]" />
      <div ref={ref} className="relative mx-auto grid max-w-[1240px] items-center gap-14 px-8 py-24 lg:grid-cols-[1fr_1.15fr]">
        <div>
          <p className="mb-4 inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.18em] text-[#5b6672]"><span className="size-1.5 rounded-full bg-[#0d9488]" />API</p>
          <h2 className="font-display text-[clamp(28px,2.8vw,40px)] font-normal leading-[1.08] tracking-[-0.03em]">Build on Tell's intelligence.</h2>
          <p className="mt-3 max-w-[480px] text-[15px] leading-[1.65] text-[#3d4753]">Markets, wallets, perps, signals and leaderboards as JSON. The same data the app uses, for your bots, desks and dashboards. One key, sent as a bearer token.</p>
          <ul className="mt-7 space-y-1">
            {ENDPOINTS.map((x, k) => (
              <li key={x.path}>
                <button onClick={() => { setI(k); setPinned(true); }}
                  className={`flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left transition ${k === i ? "bg-white shadow-[0_6px_24px_-12px_rgba(11,15,20,0.25)] ring-1 ring-black/[0.06]" : "hover:bg-white/60"}`}>
                  <span className={`w-8 shrink-0 font-mono text-[10px] font-semibold ${k === i ? "text-[#0d9488]" : "text-[#8a96a3]"}`}>GET</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-mono text-[13px] ${k === i ? "text-[#0b0f14]" : "text-[#3d4753]"}`}>{x.path}</span>
                    {k === i && <span className="mt-0.5 block text-[12px] text-[#5b6672]">{x.what}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-8 flex gap-3">
            <button onClick={getKey} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0b0f14] px-4 text-[13.5px] font-medium text-white transition hover:bg-black">
              <KeyRound className="size-4" />Get an API key
            </button>
            <button onClick={getKey} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-black/[0.12] bg-white/70 px-4 text-[13.5px] text-[#0b0f14] transition hover:bg-white">
              Quick start <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
        <div className="relative">
          <div className="relative overflow-hidden rounded-2xl bg-[#0b0f14] shadow-[0_40px_100px_-30px_rgba(11,15,20,0.55)] ring-1 ring-black/20">
            <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-3">
              <span className="flex gap-1.5">{[0, 1, 2].map((x) => <span key={x} className="size-2.5 rounded-full bg-white/[0.12]" />)}</span>
              <span className="ml-3 truncate font-mono text-[11.5px] text-[#9aa7b4]"><span className="text-[#5eead4]">{cmd.slice(0, 3)}</span>{cmd.slice(3)}{!body && <span className="ml-px inline-block h-3.5 w-[7px] translate-y-0.5 animate-pulse bg-[#5eead4]" />}</span>
              <span className={`ml-auto shrink-0 font-mono text-[11px] transition-opacity ${typing ? "opacity-0" : "opacity-100"} text-[#4ade80]`}>200 OK · 38 ms</span>
            </div>
            <pre className="min-h-[300px] overflow-x-auto p-5 font-mono text-[12.5px] leading-[1.7]"><Json text={body} />{body && typing && <span className="ml-px inline-block h-3.5 w-[7px] translate-y-0.5 bg-[#5eead4]" />}</pre>
            <div className="border-t border-white/[0.07] px-4 py-2.5 font-mono text-[11px] text-[#7d8a99]">Authorization: Bearer tell_••••••••••••</div>
          </div>
        </div>
      </div>
    </section>
  );
}
