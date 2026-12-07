// /m, /w and /p without a market, wallet or perp: the search, the way the homepage hero shows it.
import { useQuery } from "@tanstack/react-query";
import { HeroSearch, type Trending } from "../home/HeroSearch";
import { get } from "../lib/api";

const LINE = {
  market: "Search a market by its question, an outcome or a name.",
  wallet: "Paste a Solana or Polygon address to see its positions, skill and perps.",
  perp: "Search a perp by its ticker: SOL, BTC, ETH and more.",
} as const;

export default function SearchPage({ kind }: { kind: keyof typeof LINE }) {
  const { data } = useQuery({ queryKey: ["home"], queryFn: () => get<{ trending: Trending }>("/home"), staleTime: 110_000 });
  return (
    <div className="relative flex min-h-[72vh] flex-col items-center pt-[9vh]">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_50%_20%,rgba(45,212,191,0.08),transparent_60%)]" />
      <p className="relative inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.18em] text-fg-3"><span className="size-1.5 rounded-full bg-accent" />Search</p>
      <h1 className="relative mt-3 font-display text-[34px] tracking-[-0.03em] text-fg">Every market has a <span className="text-accent">tell.</span></h1>
      <p className="relative mt-2 text-[14px] text-fg-3">{LINE[kind]}</p>
      <div className="relative mt-9 w-full max-w-[680px] px-4"><HeroSearch trending={data?.trending} /></div>
    </div>
  );
}
