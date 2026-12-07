// Graded in public: the real receipts wall and ledger numbers, plus the closing call to action and footer.
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Logo } from "../../components/Layout";
import { type Batch, get, type Signal, useLedgerStats } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { ago, cents, int, marketTitle, short, TYPE_LABEL, utc } from "../../lib/format";
import { reducedMotion, SectionHead, useInView } from "./common";

/** A paper-receipt edge: zigzag along the bottom. */
const ZIGZAG = (() => {
  const n = 22, pts = ["0 0", "100% 0", "100% calc(100% - 7px)"];
  for (let k = n; k > 0; k--) pts.push(`${((k - 0.5) / n) * 100}% 100%`, `${((k - 1) / n) * 100}% calc(100% - 7px)`);
  return `polygon(${pts.join(", ")})`;
})();

function Barcode({ seed }: { seed: string }) {
  const bars = (seed || "0").slice(0, 40).split("").map((h) => parseInt(h, 16) || 1);
  return <div className="flex h-7 items-stretch justify-center gap-[2px]" aria-hidden>{bars.map((w, i) => <span key={i} className="bg-[#26221c]" style={{ width: (w % 3) + 1, opacity: i % 7 === 3 ? 0.35 : 0.9 }} />)}</div>;
}
const Rule = () => <div className="my-3 border-t border-dashed border-[#26221c]/30" />;
const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3 py-[1.5px]"><span className="text-[#6b6458]">{k}</span><span className="truncate text-right">{v}</span></div>;

/** One committed signal, printed like a receipt. */
function Receipt({ s, b }: { s: Signal; b: Batch | undefined }) {
  const stamp = !s.grade ? { t: "Committed", c: "border-[#0f766e] text-[#0f766e]" } : s.grade.won ? { t: "Called it", c: "border-[#15803d] text-[#15803d]" } : { t: "Missed", c: "border-[#b91c1c] text-[#b91c1c]" };
  return (
    <div className="relative w-[330px] bg-[#efebe2] px-6 pb-9 pt-6 font-mono text-[11px] text-[#26221c]" style={{ clipPath: ZIGZAG }}>
      <div className="text-center"><div className="text-[13px] font-bold tracking-[0.32em]">TELL</div><div className="mt-0.5 text-[9px] tracking-[0.24em] text-[#6b6458]">SIGNAL RECEIPT</div></div>
      <Rule />
      <Row k="ID" v={s.id} /><Row k="FIRED" v={`${utc(s.fired_at).slice(0, 16)} UTC`} />
      <Rule />
      <div className="line-clamp-2 min-h-[30px] font-sans text-[12px] font-medium leading-snug">{marketTitle(s.question, s.market_id)}</div>
      <div className="mt-1.5"><Row k="CALL" v={`${s.direction ?? "–"} @ ${cents(s.price_at_fire)}`} /><Row k="SIGNAL" v={TYPE_LABEL[s.type] ?? s.type} /><Row k="SCORE" v={`${s.score} / 100`} /></div>
      <Rule />
      <Row k="SHA-256" v={`${s.payload_hash.slice(0, 10)}…${s.payload_hash.slice(-6)}`} />
      <Row k="BATCH" v={`#${s.batch_id}${b ? ` · slot ${b.slot.toLocaleString("en-US")}` : ""}`} />
      <Row k="SOLANA TX" v={b ? short(b.tx_signature, 6) : "on-chain"} />
      <Rule />
      <Barcode seed={s.payload_hash} />
      <div className={`absolute right-3 top-4 rotate-[-10deg] rounded-md border-2 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] opacity-75 ${stamp.c}`}>{stamp.t}</div>
    </div>
  );
}

export function Receipts() {
  const signals = useQuery({ queryKey: ["home-receipts"], queryFn: () => get<{ signals: Signal[] }>("/signals?limit=200"), staleTime: 60_000 });
  const batches = useQuery({ queryKey: ["home-batches"], queryFn: () => get<{ batches: Batch[] }>("/ledger/batches?limit=60"), staleTime: 60_000 });
  const stats = useLedgerStats();
  const list = (signals.data?.signals ?? []).filter((s) => s.status !== "void");
  const byBatch = new Map((batches.data?.batches ?? []).map((b) => [b.id, b]));
  const last = batches.data?.batches[0];
  const committed = list.filter((s) => s.batch_id != null && s.payload_hash).slice(0, 8);
  const fired = (stats.data?.by_type ?? []).reduce((a, r) => a + Number(r.fired), 0);
  const graded = (stats.data?.by_type ?? []).reduce((a, r) => a + Number(r.graded), 0);
  const right = Math.round((stats.data?.by_type ?? []).reduce((a, r) => a + Number(r.graded) * Number(r.win_rate ?? 0), 0));
  const [ref, inView] = useInView<HTMLDivElement>(true, 0.25);
  const [k, setK] = useState(0);
  useEffect(() => { if (!inView || committed.length < 2 || reducedMotion()) return; const t = setInterval(() => setK((x) => x + 1), 3800); return () => clearInterval(t); }, [inView, committed.length]);
  const deck = committed.length ? [0, 1, 2].map((j) => committed[(k + j) % committed.length]!) : [];
  const front = deck[0]; const fb = front?.batch_id != null ? byBatch.get(front.batch_id) : undefined;
  const POS = ["translate(0,0) rotate(0deg)", "translate(-26px,14px) rotate(-4deg) scale(0.97)", "translate(30px,24px) rotate(5deg) scale(0.94)"];
  const chain: Array<[string, string]> = [
    ["Signal", front?.id ?? "S-…"], ["SHA-256", front ? `${front.payload_hash.slice(0, 8)}…` : "…"],
    ["Merkle root", fb ? `${fb.merkle_root.slice(0, 8)}…` : "…"], ["Solana", fb ? short(fb.tx_signature, 4) : "…"],
  ];
  return (
    <section id="ledger" className="mx-auto max-w-[1240px] px-8 py-24">
      <div ref={ref} className="grid items-center gap-14 lg:grid-cols-[1fr_1fr]">
        <div>
          <SectionHead small eyebrow="The Ledger" title={<>Graded in public. <span className="text-fg-3">Not edited after.</span></>}
            sub="Every signal is hashed and committed to Solana within a minute of firing, before its market resolves. When the outcome lands it's graded right or wrong, and anyone can check the record in their own browser." />
          <div className="-mt-3 grid grid-cols-2 gap-3">
            {([
              [fired ? int(fired) : "–", "signals committed on-chain"],
              [last ? `#${last.id}` : "–", `batches on Solana${last ? ` · latest ${ago(last.committed_at)}` : ""}`],
              [graded ? `${right}/${graded}` : "Pending", graded ? "graded right so far" : "first grades land as markets resolve"],
              ["≤ 1 min", "from signal to Solana"],
            ] as Array<[string, string]>).map(([v, l]) => (
              <div key={l} className="rounded-xl border border-white/[0.06] bg-surface/50 px-4 py-3"><div className="num text-[20px] text-fg">{v}</div><div className="mt-0.5 text-[11.5px] text-fg-3">{l}</div></div>
            ))}
          </div>
          <ol className="mt-5 flex items-center gap-1.5 overflow-hidden rounded-xl border border-accent/20 bg-[#0c1219] px-3 py-3" aria-label="How a receipt is proven">
            {chain.map(([label, v], n) => (
              <li key={label} className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="min-w-0 flex-1 text-center"><span className="block text-[9.5px] uppercase tracking-[0.14em] text-fg-3">{label}</span><span className="num block truncate text-[11.5px] text-accent">{v}</span></span>
                {n < chain.length - 1 && <ArrowRight className="size-3.5 shrink-0 text-fg-3/60" aria-hidden />}
              </li>
            ))}
          </ol>
          <div className="mt-5 flex items-center gap-4 text-[13px]">
            <Link to="/ledger" className="inline-flex items-center gap-1.5 text-accent hover:underline">Open the ledger <ArrowRight className="size-3.5" /></Link>
            {fb && <a href={fb.explorer} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-fg-3 hover:text-fg">This batch on Solana <ExternalLink className="size-3" /></a>}
          </div>
        </div>
        <div className="relative grid h-[460px] place-items-center">
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_50%,color-mix(in_oklab,var(--accent)_10%,transparent),transparent_60%)]" />
          {!deck.length ? <span className="text-[13px] text-fg-3">Loading the ledger…</span> : [...deck].reverse().map((s) => {
            const pos = deck.indexOf(s);
            return (
              <Link key={s.id} to={`/signals/${s.id}`} className="absolute transition-all duration-700 ease-out drop-shadow-[0_30px_40px_rgba(0,0,0,0.55)]"
                style={{ transform: POS[pos], opacity: pos === 0 ? 1 : pos === 1 ? 0.7 : 0.4, zIndex: 3 - pos }} aria-label={`Receipt ${s.id}`}>
                <Receipt s={s} b={s.batch_id != null ? byBatch.get(s.batch_id) : undefined} />
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function Closing() {
  const openSignIn = useAuth((a) => a.openSignIn);
  return (
    <>
      <section id="start" className="relative overflow-hidden border-t border-line">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_120%,color-mix(in_oklab,var(--accent)_14%,transparent),transparent_60%)]" />
        <div className="relative mx-auto flex max-w-[900px] flex-col items-center px-8 py-32 text-center">
          <h2 className="font-display text-[clamp(36px,4.4vw,60px)] font-normal leading-[1.04] tracking-[-0.035em] text-fg">See the tell<br />before the market does.</h2>
          <p className="mt-5 max-w-[520px] text-[16px] leading-relaxed text-fg-2">Free to explore. Sign in for real-time signals, alerts and watchlists.</p>
          <div className="mt-9 flex gap-3">
            <Link to="/pulse" className="inline-flex h-11 items-center gap-2 rounded-lg bg-fg px-5 text-[14px] font-medium text-bg transition hover:opacity-90">Open the live dashboard <ArrowRight className="size-4" aria-hidden /></Link>
            <button onClick={() => openSignIn(null)} className="h-11 rounded-lg bg-accent px-5 text-[14px] font-medium text-bg transition hover:brightness-110">Sign in</button>
          </div>
        </div>
      </section>
      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-[1240px] gap-10 px-8 py-14 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div><Logo /><p className="mt-4 max-w-[300px] text-[13px] leading-relaxed text-fg-3">Intelligence for Solana perps and prediction markets. Tell never trades, holds funds or gives financial advice.</p></div>
          {[["Product", [["Live dashboard", "/pulse"], ["Signals", "/signals"], ["Markets", "/markets"], ["Leaderboard", "/leaderboard"]]],
            ["Proof", [["The Ledger", "/ledger"], ["Methodology", "/#methodology"], ["API", "/#api"]]],
            ["Follow", [["X · @tell_analytics", "https://x.com/tell_analytics"], ["Telegram", "https://t.me"]]]].map(([h, links]) => (
            <div key={h as string}><div className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.16em] text-fg-3">{h as string}</div>
              <ul className="space-y-2 text-[13.5px]">{(links as string[][]).map(([l, to]) => <li key={l}>{to!.startsWith("http") ? <a href={to} target="_blank" rel="noreferrer" className="text-fg-2 hover:text-fg">{l}</a> : <Link to={to!} className="text-fg-2 hover:text-fg">{l}</Link>}</li>)}</ul></div>
          ))}
        </div>
        <div className="mx-auto max-w-[1240px] px-8 pb-10 text-[12px] text-fg-3">© 2026 Tell. Every market has a <span className="text-accent">tell.</span></div>
      </footer>
    </>
  );
}
