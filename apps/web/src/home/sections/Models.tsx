// Methodology: how a score is made (four steps), then the nine models, each with the question it answers, an honest
// status, and what is live today (real numbers where we have them).
import { Activity, Check, Database, Fingerprint, GitMerge, Gauge, Layers, Newspaper, Network, Radar, ScanSearch, ShieldCheck, Sparkles, Waves, type LucideIcon } from "lucide-react";
import { SectionHead } from "./common";

type Status = "live" | "training" | "building" | "next";
// "tested": results from held-out time (ml/*/results), never the data a model learned from
const MODELS: Array<{ code: string; name: string; q: string; today: string; status: Status; icon: LucideIcon; tested?: boolean }> = [
  { code: "uf", name: "Informed-flow classifier", q: "Is this trade informed?", icon: Waves, status: "training", tested: true,
    today: "v1 knows each wallet's record at the time of the trade, but still doesn't beat the market price, so the rules stay live. What held up: proven wallets' big trades beat their price by +1.5¢ per $1 on unseen months." },
  { code: "xmatch", name: "Cross-venue matcher", q: "Is this market on World?", icon: GitMerge, status: "live",
    today: "Polymarket to World, matched on text, then numbers, dates and names must all agree." },
  { code: "pskill", name: "Perps trader skill", q: "Is this perps trader good, or lucky?", icon: Gauge, status: "live",
    today: "PnL per dollar traded, shrunk for luck, across Jupiter and Phoenix; 10+ closes." },
  { code: "link", name: "Wallet-link model", q: "Do these wallets share an owner?", icon: Network, status: "training",
    today: "Funding families and same-side entries within 10 minutes, live on every map." },
  { code: "anom", name: "Market anomaly detector", q: "Is this market behaving abnormally?", icon: Radar, status: "live", tested: true,
    today: "On unseen months, the hours it flagged most strongly saw a 5¢+ move within 6 hours 43% of the time (the old rule: 19%, an ordinary hour: 9%)." },
  { code: "style", name: "Trader style clusters", q: "What kind of trader is this?", icon: Fingerprint, status: "live", tested: true,
    today: "Five styles across 298k wallets, stable when re-fit on resampled data. Politics specialists hold the most top-10% traders (21%)." },
  { code: "est", name: "Tell estimate", q: "What is this market really worth?", icon: Sparkles, status: "training", tested: true,
    today: "Trained on 27k resolved markets. A day out it doesn't beat the market price, so it stays off." },
  { code: "cascade", name: "Liquidation cascade risk", q: "Will this move set off a chain of liquidations?", icon: Activity, status: "live", tested: true,
    today: "On unseen weeks, the riskiest 5% of moments held 77% of the next hour's liquidation waves (best simple baseline: 67%)." },
  { code: "news", name: "News matcher", q: "When did the news actually break?", icon: Newspaper, status: "next",
    today: "Timestamped news, so Tell can measure who moved before it." },
];

const STATUS: Record<Status, { label: string; dot: string; text: string; bar: string; w: string }> = {
  live: { label: "Live", dot: "bg-good", text: "text-good", bar: "bg-good/70", w: "100%" },
  training: { label: "Training", dot: "bg-accent", text: "text-accent", bar: "bg-accent/70", w: "68%" },
  building: { label: "Building", dot: "bg-heat-2", text: "text-heat-2", bar: "bg-heat-2/60", w: "40%" },
  next: { label: "Next", dot: "bg-fg-3", text: "text-fg-3", bar: "bg-fg-3/50", w: "14%" },
};

// what the models learn from (ml/*/results): Tell's own history, judged only on later data they never saw
const TRAINED: Array<[string, string]> = [
  ["11.1M", "resolved positions"], ["714k", "perps moments, every 15 min"], ["1.17M", "graded trades"], ["34", "perps markets"],
];

const STEPS: Array<{ icon: LucideIcon; title: string; text: string }> = [
  { icon: Database, title: "Collect", text: "Every trade on World, Polymarket, Jupiter, Phoenix and Velocity, with the wallet behind it." },
  { icon: ScanSearch, title: "Know the wallet", text: "Track record, funding trail, linked wallets and trading style." },
  { icon: Layers, title: "Score", text: "Rules fire live. A model takes over a score only where it beats them on resolved markets." },
  { icon: ShieldCheck, title: "Prove", text: "Every signal is hashed to Solana before its market resolves, then graded in public." },
];

export function Models() {
  const counts = (["live", "training", "building", "next"] as Status[]).map((s) => [s, MODELS.filter((m) => m.status === s).length] as const);
  return (
    <section id="methodology" className="mx-auto max-w-[1240px] px-8 py-24">
      <SectionHead small eyebrow="Methodology" title={<>Nine models. <span className="text-fg-3">Every score explains itself.</span></>}
        sub="Rules give transparent signals from day one. A model goes live only when it beats them on later data it never saw, and we publish the results either way."
        right={<div className="flex flex-wrap gap-2">{counts.map(([s, n]) => (
          <span key={s} className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-surface/60 px-2.5 py-1 text-[11.5px] text-fg-2"><span className={`size-1.5 rounded-full ${STATUS[s].dot}`} /><span className="num text-fg">{n}</span> {STATUS[s].label.toLowerCase()}</span>
        ))}</div>} />

      {/* how a score is made */}
      <ol className="relative mb-10 grid gap-4 rounded-2xl border border-white/[0.06] bg-surface/40 p-5 md:grid-cols-4">
        <div aria-hidden className="pointer-events-none absolute left-[12%] right-[12%] top-[38px] hidden h-px bg-gradient-to-r from-accent/0 via-accent/35 to-accent/0 md:block" />
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative flex flex-col items-start gap-2.5 md:items-center md:text-center">
            <span className="relative grid size-11 place-items-center rounded-full border border-accent/35 bg-[#0c1219] text-accent shadow-[0_0_20px_-6px_rgba(45,212,191,0.6)]">
              <s.icon className="size-[18px]" strokeWidth={1.8} />
              <span className="num absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-accent text-[9px] font-bold text-bg">{i + 1}</span>
            </span>
            <span className="text-[13.5px] font-medium text-fg">{s.title}</span>
            <span className="max-w-[240px] text-[12px] leading-relaxed text-fg-3">{s.text}</span>
          </li>
        ))}
      </ol>

      {/* what the models are trained on, and the bar they have to clear */}
      <div data-demo="trained" className="mb-10 grid items-center gap-6 rounded-2xl border border-accent/20 bg-[linear-gradient(90deg,rgba(45,212,191,0.07),rgba(45,212,191,0.015))] px-6 py-5 lg:grid-cols-[1fr_auto]">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-accent"><Database className="size-3" aria-hidden />Trained on Tell's own data</div>
          <dl className="mt-3 grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
            {TRAINED.map(([v, l]) => (
              <div key={l} data-demo={`trained-${l.split(" ")[0]}`}>
                <dt className="num font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-fg">{v}</dt>
                <dd className="text-[12px] text-fg-3">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
        <ul className="space-y-2 text-[13px] text-fg-2">
          <li data-demo="tested-later" className="flex items-center gap-2"><Check className="size-4 text-good" aria-hidden />Tested on later data it never saw</li>
          <li data-demo="beats-rules" className="flex items-center gap-2"><Check className="size-4 text-good" aria-hidden />Goes live only if it beats the rules</li>
        </ul>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {MODELS.map((m) => {
          const st = STATUS[m.status];
          return (
            <article key={m.code} data-demo={`model-${m.code}`} className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-gradient-to-b from-surface/80 to-surface/30 p-5 transition duration-300 hover:border-accent/25 hover:shadow-[0_0_40px_-22px_rgba(45,212,191,0.6)]">
              <div className="flex items-start justify-between">
                <span className="grid size-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-fg-2 transition group-hover:border-accent/30 group-hover:text-accent"><m.icon className="size-[18px]" strokeWidth={1.8} /></span>
                <span className={`inline-flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.12em] ${st.text}`}><span className={`size-1.5 rounded-full ${st.dot} ${m.status === "live" ? "animate-pulse" : ""}`} />{st.label}</span>
              </div>
              <h3 className="mt-4 text-[15px] font-medium text-fg">{m.name}</h3>
              <p className="mt-1 font-display text-[17px] leading-snug tracking-[-0.01em] text-fg-2">“{m.q}”</p>
              <p className="mt-3 flex-1 text-[12.5px] leading-relaxed text-fg-3"><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-3/80">{m.tested ? "Tested · " : "Today · "}</span>{m.today}</p>
              <div className="mt-4 flex items-center gap-2">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.05]"><div className={`h-full rounded-full ${st.bar}`} style={{ width: st.w }} /></div>
                <span className="font-mono text-[10px] text-fg-3">{m.code}</span>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
