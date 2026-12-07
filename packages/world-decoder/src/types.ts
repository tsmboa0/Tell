// Shapes of an RPC `getTransaction` response with encoding "jsonParsed".
// Only the fields the decoder reads are typed.

export interface TokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

export interface ParsedInstruction {
  programId: string;
  program?: string;
  accounts?: string[];
  data?: string;
  parsed?: { type?: string; info?: Record<string, unknown> } | string;
}

export interface RpcTransaction {
  slot: number;
  blockTime: number | null;
  version?: number | "legacy";
  transaction: {
    signatures: string[];
    message: {
      accountKeys: Array<{ pubkey: string; signer: boolean; writable: boolean } | string>;
      instructions: ParsedInstruction[];
    };
  };
  meta: {
    err: unknown;
    fee: number;
    logMessages?: string[] | null;
    preTokenBalances?: TokenBalance[] | null;
    postTokenBalances?: TokenBalance[] | null;
    innerInstructions?: Array<{ index: number; instructions: ParsedInstruction[] }> | null;
  } | null;
}

export type TxKind = "trade" | "redeem" | "market_init" | "burn" | "resolution" | "price_post" | "market_close" | "cleanup" | "failed" | "unknown";
export type Route = "inventory" | "mint" | "merge" | "hybrid" | "unknown";

/** One economic trade, before market enrichment (market id comes from the mint registry). */
export interface Fill {
  id: string;                 // signature:leg
  signature: string;
  slot: number;
  blockTime: number | null;   // unix seconds
  leg: number;
  side: "BUY" | "SELL";
  outcomeMint: string;
  oppositeMint: string | null; // learned from mint-route trades: the other outcome of the same market
  taker: string;               // the position holder (outcome recipient on buys, sender on sells)
  payer: string;               // the signer whose CASH moved (may equal taker)
  maker: string | null;        // owner on the other side of the outcome tokens
  makerProgram: string | null; // Janus, 2DNbzP, other
  route: Route;
  qty: string;                 // decimal string, outcome tokens
  mintedQty: string;           // part created as a fresh YES+NO pair (mint route) or merged (sell)
  inventoryQty: string;        // part taken from (buy) or given to (sell) a maker inventory
  cashGross: string;           // what the taker paid (buy) or received (sell), CASH
  fees: string;                // total fees, CASH
  feeBreakdown: Array<{ owner: string; amount: string }>;
  paidWith: { mint: string; amount: string } | null; // non-CASH token the user paid with (swapped to CASH in the same tx)
  swapSource: string | null;  // AMM pool owner that supplied the CASH when the user paid with another token
  price: string;               // ex-fee price per outcome token, 0..1
  effectivePrice: string;      // incl. fees
  needsReview: boolean;
}

export interface MarketEvent {
  id: string;
  signature: string;
  slot: number;
  blockTime: number | null;
  kind: "initialize" | "redeem" | "burn" | "determine_outcome" | "post_prices" | "close_market";
  wallet: string | null;
  mint: string | null;
  amount: string;             // CASH for redeem, tokens for burn
  newMints?: string[];        // initialize
  marketAccount?: string;     // on-chain market account (operator instructions)
  outcomeBps?: number;        // determine_outcome: 10000 = YES/Up, 0 = NO/Down
  feedId?: string;            // post_prices
  windowStart?: number;       // post_prices, unix ms
  windowEnd?: number;
  openRaw?: string | null;    // post_prices, raw u64 (scale depends on the feed)
  closeRaw?: string | null;
}

export interface WalletLink {
  a: string;
  b: string;
  kind: "co_signer" | "proceeds_destination";
  signature: string;
}

export interface DecodeResult {
  signature: string;
  kind: TxKind;
  fills: Fill[];
  events: MarketEvent[];
  mintsSeen: string[];        // outcome mints touched: feed the registry
  mintAuthorities: Record<string, string>; // mint -> mint authority (= market id), from mintTo / initializeMint instructions
  links: WalletLink[];
  warnings: string[];
}
