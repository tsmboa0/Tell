// Which venues list each perp market (from /perps/markets): drives "Trade on Phoenix" on every perps surface.
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { get } from "../lib/api";

export interface PerpMarketRow { market: string; venues: string[]; price: number | null; change_24h: number | null; vol_24h: number; trades_24h: number; traders_24h: number; liq_24h: number; buy_share: number | null; last: string | null }
export const usePerpMarkets = () => useQuery({ queryKey: ["perp-markets"], staleTime: 60_000, refetchInterval: 120_000, queryFn: () => get<{ markets: PerpMarketRow[] }>("/perps/markets") });
/** Which venues list a perp market (for Phoenix links on any perps surface). */
export function usePerpVenues(): Map<string, string[]> {
  const q = usePerpMarkets();
  return useMemo(() => new Map((q.data?.markets ?? []).map((m) => [m.market, m.venues])), [q.data]);
}
