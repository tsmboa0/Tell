import {
  CASH_MINT, DFLOW_PROGRAM, FEE_WALLETS, KNOWN_MAKER_WALLETS, MAKER_PROGRAMS, STABLE_MINTS, TOKEN_2022_PROGRAM, WORLD_PROGRAM,
} from "./constants.js";
import { parseWorldIx } from "./world-ix.js";
import type {
  DecodeResult, Fill, MarketEvent, ParsedInstruction, RpcTransaction, TokenBalance, WalletLink,
} from "./types.js";

const DECIMALS = 6; // CASH and World outcome tokens both use 6 decimals
const SCALE = 10n ** BigInt(DECIMALS);

/** Format integer base units as a decimal string. */
export function fmt(units: bigint, decimals = DECIMALS): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const s = abs.toString().padStart(decimals + 1, "0");
  const out = `${s.slice(0, -decimals)}.${s.slice(-decimals)}`.replace(/\.?0+$/, "");
  return (neg ? "-" : "") + (out === "" ? "0" : out);
}

/** Divide two base-unit amounts, returning a decimal string with 8 places. */
function ratio(num: bigint, den: bigint): string {
  if (den === 0n) return "0";
  const q = (num * 10n ** 8n) / den;
  return fmt(q, 8);
}

type Deltas = Map<string, Map<string, bigint>>; // owner -> mint -> delta (base units)

function tokenDeltas(meta: NonNullable<RpcTransaction["meta"]>): { deltas: Deltas; outcomeMints: Set<string> } {
  const byIndex = new Map<number, { pre?: TokenBalance; post?: TokenBalance }>();
  for (const b of meta.preTokenBalances ?? []) byIndex.set(b.accountIndex, { ...byIndex.get(b.accountIndex), pre: b });
  for (const b of meta.postTokenBalances ?? []) byIndex.set(b.accountIndex, { ...byIndex.get(b.accountIndex), post: b });

  const deltas: Deltas = new Map();
  const outcomeMints = new Set<string>();
  for (const { pre, post } of byIndex.values()) {
    const ref = post ?? pre!;
    const owner = ref.owner ?? `account:${ref.accountIndex}`;
    const d = BigInt(post?.uiTokenAmount.amount ?? "0") - BigInt(pre?.uiTokenAmount.amount ?? "0");
    if (ref.mint !== CASH_MINT && ref.programId === TOKEN_2022_PROGRAM) outcomeMints.add(ref.mint);
    if (d === 0n) continue;
    const m = deltas.get(owner) ?? new Map<string, bigint>();
    m.set(ref.mint, (m.get(ref.mint) ?? 0n) + d);
    deltas.set(owner, m);
  }
  return { deltas, outcomeMints };
}

function allInstructions(tx: RpcTransaction): ParsedInstruction[] {
  const inner = (tx.meta?.innerInstructions ?? []).flatMap((g) => g.instructions);
  return [...tx.transaction.message.instructions, ...inner];
}

function signersOf(tx: RpcTransaction): string[] {
  return tx.transaction.message.accountKeys
    .filter((k): k is { pubkey: string; signer: boolean; writable: boolean } => typeof k !== "string" && k.signer)
    .map((k) => k.pubkey);
}

const cash = (d: Deltas, o: string) => d.get(o)?.get(CASH_MINT) ?? 0n;

export function decodeTransaction(tx: RpcTransaction): DecodeResult {
  const signature = tx.transaction.signatures[0]!;
  const base: DecodeResult = { signature, kind: "unknown", fills: [], events: [], mintsSeen: [], mintAuthorities: {}, links: [], warnings: [] };
  const meta = tx.meta;
  if (!meta) return { ...base, warnings: ["missing meta"] };
  if (meta.err) return { ...base, kind: "failed" };

  const logs = meta.logMessages ?? [];
  const has = (name: string) => logs.some((l) => l.endsWith(`Instruction: ${name}`));
  const ixs = allInstructions(tx);
  const programs = new Set(ixs.map((i) => i.programId));
  const { deltas, outcomeMints } = tokenDeltas(meta);
  base.mintsSeen = [...outcomeMints];
  // The mint authority is the market id. MintTo and InitializeMint name it, even after the mint is closed.
  for (const i of ixs) {
    if (i.programId !== TOKEN_2022_PROGRAM || typeof i.parsed !== "object" || !i.parsed) continue;
    const info = (i.parsed.info ?? {}) as { mint?: string; mintAuthority?: string };
    if (info.mint && info.mintAuthority && /^(mintTo|mintToChecked|initializeMint|initializeMint2)$/.test(i.parsed.type ?? "")) {
      base.mintAuthorities[info.mint] = info.mintAuthority;
    }
  }
  const meta0 = { signature, slot: tx.slot, blockTime: tx.blockTime };

  // ---------- operator instructions: prices, outcomes, closes ----------
  const opEvents: MarketEvent[] = [];
  ixs.filter((i) => i.programId === WORLD_PROGRAM).forEach((i, n) => {
    const w = parseWorldIx(i.data, i.accounts);
    if (!w) return;
    const id = `${signature}:op${n}`;
    if (w.kind === "determine_outcome") {
      opEvents.push({ id, ...meta0, kind: "determine_outcome", wallet: w.operator, mint: null, amount: "0", marketAccount: w.market, outcomeBps: w.outcomeBps });
    } else if (w.kind === "post_prices") {
      opEvents.push({ id, ...meta0, kind: "post_prices", wallet: w.operator, mint: null, amount: "0", marketAccount: w.market,
        feedId: w.feedId, windowStart: w.windowStart, windowEnd: w.windowEnd, openRaw: w.openRaw, closeRaw: w.closeRaw });
    } else {
      opEvents.push({ id, ...meta0, kind: "close_market", wallet: w.operator, mint: null, amount: "0" });
    }
  });
  if (opEvents.length && deltas.size === 0) {
    const kind = opEvents.some((e) => e.kind === "determine_outcome") ? "resolution"
      : opEvents.some((e) => e.kind === "post_prices") ? "price_post" : "market_close";
    return { ...base, kind, events: opEvents };
  }

  // ---------- market creation ----------
  if (has("InitializeMint2") && has("InitializePermanentDelegate") && programs.has(WORLD_PROGRAM)) {
    const newMints = ixs
      .filter((i) => i.programId === TOKEN_2022_PROGRAM && typeof i.parsed === "object" && i.parsed?.type === "initializeMint2")
      .map((i) => String((i.parsed as { info: { mint: string } }).info.mint));
    base.mintsSeen = [...new Set([...base.mintsSeen, ...newMints])];
    const ev: MarketEvent = { id: `${signature}:init`, ...meta0, kind: "initialize", wallet: null, mint: null, amount: "0", newMints };
    return { ...base, kind: "market_init", events: [ev] };
  }

  // ---------- trades (routed through DFlow) ----------
  if (programs.has(DFLOW_PROGRAM) && outcomeMints.size > 0) {
    return decodeTrade(tx, base, deltas, outcomeMints, programs);
  }

  // ---------- redemption: outcome tokens burned, CASH paid out ----------
  if (has("Burn")) {
    const events: MarketEvent[] = [];
    let leg = 0;
    for (const [owner, m] of deltas) {
      for (const [mint, d] of m) {
        if (!outcomeMints.has(mint) || d >= 0n) continue;
        const received = cashReceivedFor(deltas, owner, -d);
        if (received > 0n) {
          events.push({ id: `${signature}:${leg++}`, ...meta0, kind: "redeem", wallet: owner, mint, amount: fmt(received) });
        } else {
          events.push({ id: `${signature}:${leg++}`, ...meta0, kind: "burn", wallet: owner, mint, amount: fmt(-d) });
        }
      }
    }
    const kind = events.some((e) => e.kind === "redeem") ? "redeem" : events.length ? "burn" : "cleanup";
    return { ...base, kind, events };
  }

  if (has("CloseAccount") && deltas.size === 0) return { ...base, kind: "cleanup" };
  if (deltas.size === 0) return { ...base, kind: "cleanup" };
  return { ...base, warnings: ["unclassified transaction with balance changes"] };
}

/**
 * CASH paid for a redemption. The burner and the CASH recipient can differ (operator-run redemptions),
 * so match the payout amount (1 CASH per winning token) first, then fall back to the burner's own gain.
 */
function cashReceivedFor(deltas: Deltas, burner: string, burned: bigint): bigint {
  const own = cash(deltas, burner);
  if (own > 0n) return own;
  for (const [, m] of deltas) {
    const c = m.get(CASH_MINT) ?? 0n;
    if (c === burned) return c;
  }
  return 0n;
}

function decodeTrade(
  tx: RpcTransaction, base: DecodeResult, deltas: Deltas, outcomeMints: Set<string>, programs: Set<string>,
): DecodeResult {
  const signature = base.signature;
  const signers = new Set(signersOf(tx));
  const warnings: string[] = [];
  const makerProgramId = [...programs].find((p) => p in MAKER_PROGRAMS) ?? null;

  type Move = { owner: string; mint: string; d: bigint };
  const moves: Move[] = [];
  for (const [owner, m] of deltas) for (const [mint, d] of m) if (outcomeMints.has(mint)) moves.push({ owner, mint, d });

  const otherTokenDelta = (o: string) =>
    [...(deltas.get(o) ?? new Map<string, bigint>()).entries()].filter(([mint]) => mint !== CASH_MINT && !outcomeMints.has(mint));
  const isSwapper = (o: string) => otherTokenDelta(o).length > 0 && !signers.has(o);
  const onlyCash = (o: string) => [...(deltas.get(o)?.keys() ?? [])].every((m) => m === CASH_MINT);
  const abs = (x: bigint) => (x < 0n ? -x : x);

  // 1. The taker leg: a signer receiving (buy) or sending (sell) outcome tokens.
  const buys = moves.filter((x) => signers.has(x.owner) && x.d > 0n);
  const sells = moves.filter((x) => signers.has(x.owner) && x.d < 0n);
  const side: "BUY" | "SELL" | null = buys.length ? "BUY" : sells.length ? "SELL" : null;
  if (!side) return { ...base, kind: "trade", warnings: ["dflow trade without a signer outcome movement"] };
  const sign = side === "BUY" ? 1n : -1n; // direction of the taker's outcome change
  const legMoves = (side === "BUY" ? buys : sells).sort((a, b) => (abs(a.d) > abs(b.d) ? -1 : 1));

  const fills: Fill[] = [];
  const links: WalletLink[] = [];
  const redemptions: MarketEvent[] = [];

  legMoves.forEach((lm, leg) => {
    const qty = abs(lm.d);
    const taker = lm.owner;

    // 2. Mint (buy) or merge (sell) part. Several makers can fill one order together, so sum the opposite outcome
    //    received (or given up) by every non-taker; a CASH-only, non-signer vault receives (or pays) exactly that sum.
    let minted = 0n; let vault: string | null = null; let oppositeMint: string | null = null;
    const mintMakers: string[] = [];
    const oppByMint = new Map<string, Move[]>();
    for (const x of moves) {
      if (x.owner === taker || x.mint === lm.mint || x.d * sign <= 0n) continue;
      oppByMint.set(x.mint, [...(oppByMint.get(x.mint) ?? []), x]);
    }
    for (const [mint, group] of oppByMint) {
      const total = group.reduce((acc, x) => acc + abs(x.d), 0n);
      const v = [...deltas.keys()].find((o) => onlyCash(o) && !signers.has(o) && cash(deltas, o) === sign * total);
      if (v) { vault = v; minted = total; oppositeMint = mint; mintMakers.push(...group.map((x) => x.owner)); break; }
    }
    // 3. Inventory part: every non-taker giving (buy) or taking (sell) the same outcome.
    const invMoves = moves.filter((x) => x.owner !== taker && x.mint === lm.mint && x.d * sign < 0n);
    const inventoryQty = invMoves.reduce((acc, x) => acc + abs(x.d), 0n);
    const invOwners = new Set(invMoves.map((x) => x.owner));
    const inv = invMoves.sort((a, b) => (abs(a.d) > abs(b.d) ? -1 : 1))[0];
    const mintMaker = mintMakers[0] ?? null;
    const route: Fill["route"] = vault && inv ? "hybrid" : vault ? (side === "BUY" ? "mint" : "merge") : inv ? "inventory" : "unknown";
    if (route === "unknown") warnings.push(`leg ${leg}: could not identify maker route`);
    if (minted + inventoryQty !== qty && route !== "unknown") warnings.push(`leg ${leg}: parts ${fmt(minted)}+${fmt(inventoryQty)} != qty ${fmt(qty)}`);
    const makerSet = new Set([...invOwners, ...mintMakers]);
    // primary maker for the row: the largest contributor
    const maker = [...invMoves.map((x) => ({ o: x.owner, q: abs(x.d) })), ...(oppByMint.get(oppositeMint ?? "") ?? []).map((x) => ({ o: x.owner, q: abs(x.d) }))]
      .sort((a, b) => (a.q > b.q ? -1 : 1))[0]?.o ?? null;
    if (route === "unknown" && side === "SELL") {
      const payout = [...deltas.keys()].find((o) => !signers.has(o) && onlyCash(o) && cash(deltas, o) === -qty);
      if (payout) {
        redemptions.push({ id: `${signature}:r${leg}`, signature, slot: tx.slot, blockTime: tx.blockTime, kind: "redeem",
          wallet: taker, mint: lm.mint, amount: fmt(qty) });
        warnings.pop(); // not an unknown route: a redemption routed through DFlow
        return;
      }
    }

    // 4. The user's CASH source on a buy. Usually a signer's outflow. When the user pays with USDC, USDT, SOL or
    //    another token, DFlow swaps it to CASH inside the trade and a pool account pays the CASH instead. The pool's
    //    CASH and its incoming stablecoin can sit in different accounts, so pick among non-signer CASH outflows
    //    that aren't makers or the vault, preferring the one matching the stablecoin inflow.
    let payer = taker; let gross = 0n; let swapSource: string | null = null; let paidWith: Fill["paidWith"] = null;
    const notMaker = (o: string) => !KNOWN_MAKER_WALLETS.has(o) && !makerSet.has(o) && o !== vault;
    if (side === "BUY") {
      const s = [...signers].filter((o) => cash(deltas, o) < 0n).sort((a, b) => (cash(deltas, a) < cash(deltas, b) ? -1 : 1))[0];
      if (s) { payer = s; gross = -cash(deltas, s); }
      else {
        const cands = [...deltas.keys()].filter((o) => !signers.has(o) && cash(deltas, o) < 0n && notMaker(o));
        const stableIn = [...deltas.values()].reduce((acc, m) =>
          acc + [...m.entries()].filter(([mint, d]) => STABLE_MINTS.has(mint) && d > 0n).reduce((a, [, d]) => a + d, 0n), 0n);
        const pick = cands.length <= 1 ? cands[0]
          : stableIn > 0n ? cands.sort((a, b) => (abs(-cash(deltas, a) - stableIn) < abs(-cash(deltas, b) - stableIn) ? -1 : 1))[0]
          : cands.find((o) => isSwapper(o)) ?? cands.sort((a, b) => (cash(deltas, a) < cash(deltas, b) ? -1 : 1))[0];
        if (pick) {
          swapSource = pick; gross = -cash(deltas, pick);
          // what the user paid with: the largest outflow of a non-CASH, non-outcome token (signers first)
          const outs = [...deltas.entries()].flatMap(([o, m]) => [...m.entries()]
            .filter(([mint, d]) => mint !== CASH_MINT && !outcomeMints.has(mint) && d < 0n).map(([mint, d]) => ({ o, mint, d })))
            .sort((a, b) => Number(signers.has(b.o)) - Number(signers.has(a.o)) || (a.d < b.d ? -1 : 1));
          const best = outs.find((x) => !isSwapper(x.o) || signers.has(x.o)) ?? outs[0];
          if (best) { if (signers.has(best.o)) payer = best.o; paidWith = { mint: best.mint, amount: fmt(-best.d) }; }
          else paidWith = { mint: "SOL", amount: "unknown" }; // native SOL leaves no token balance record
        }
      }
    }

    // 5. Maker CASH wallets: known maker wallets, the inventory owner if it moved CASH, and on buys any
    //    remaining non-signer CASH outflow (the maker funding its side of a minted pair).
    const makerCash = new Set<string>();
    for (const o of deltas.keys()) {
      if (cash(deltas, o) === 0n || o === vault || o === swapSource || signers.has(o)) continue;
      if (KNOWN_MAKER_WALLETS.has(o) || makerSet.has(o)) makerCash.add(o);
      else if (side === "BUY" && cash(deltas, o) < 0n && !isSwapper(o)) makerCash.add(o);
    }
    // Inventory part on a buy: the maker is paid for the tokens it gave, and its CASH can land in a wallet other
    // than its token inventory. If no maker wallet received CASH yet, the largest CASH-only recipient is the maker;
    // fee recipients are always much smaller.
    if (side === "BUY" && route === "inventory" && ![...makerCash].some((o) => cash(deltas, o) !== 0n)) {
      const recv = [...deltas.keys()]
        .filter((o) => !signers.has(o) && o !== vault && o !== swapSource && onlyCash(o) && cash(deltas, o) > 0n && !FEE_WALLETS.has(o))
        .sort((a, b) => (cash(deltas, a) > cash(deltas, b) ? -1 : 1))[0];
      if (recv) makerCash.add(recv);
    }

    // Sell: the proceeds go to a destination wallet (often not a signer), or into a pool when paid out in another token.
    if (side === "SELL") {
      // A signer receiving CASH is the seller itself (or its co-signer); otherwise a non-signer destination.
      const signerIn = [...signers].filter((o) => cash(deltas, o) > 0n).sort((a, b) => (cash(deltas, a) > cash(deltas, b) ? -1 : 1))[0];
      const r = signerIn ?? [...deltas.keys()]
        .filter((o) => o !== vault && !makerCash.has(o) && onlyCash(o) && cash(deltas, o) > 0n && !FEE_WALLETS.has(o))
        .sort((a, b) => (cash(deltas, a) > cash(deltas, b) ? -1 : 1))[0];
      if (r) { payer = r; gross = cash(deltas, r); }
      else {
        const pools = [...deltas.keys()].filter((o) => isSwapper(o) && cash(deltas, o) > 0n);
        if (pools.length) { swapSource = pools[0]!; gross = pools.reduce((acc, o) => acc + cash(deltas, o), 0n); }
      }
    }
    if (gross === 0n) warnings.push(`leg ${leg}: no user CASH movement found`);

    // 6. Fees: CASH-only gains that aren't the vault, a maker wallet or the user's destination.
    const excluded = new Set([taker, payer, vault, swapSource, ...makerCash].filter(Boolean) as string[]);
    const feeBreakdown = [...deltas.keys()]
      .filter((o) => !excluded.has(o) && onlyCash(o) && cash(deltas, o) > 0n)
      .map((o) => ({ owner: o, amount: cash(deltas, o) }));
    const fees = feeBreakdown.reduce((acc, f) => acc + f.amount, 0n);

    // 7. Prices: ex-fee is the price the book traded at; effective is what the user actually paid or got.
    const exFee = side === "BUY" ? gross - fees : gross + fees;
    fills.push({
      id: `${signature}:${leg}`, signature, slot: tx.slot, blockTime: tx.blockTime, leg,
      side, outcomeMint: lm.mint, oppositeMint, taker, payer, maker,
      makerProgram: makerProgramId ? MAKER_PROGRAMS[makerProgramId]! : null,
      route, qty: fmt(qty), mintedQty: fmt(minted), inventoryQty: fmt(inventoryQty),
      cashGross: fmt(gross), fees: fmt(fees),
      feeBreakdown: feeBreakdown.map((f) => ({ owner: f.owner, amount: fmt(f.amount) })),
      paidWith, swapSource,
      price: ratio(exFee, qty), effectivePrice: ratio(gross, qty),
      needsReview: route === "unknown" || legMoves.length > 1 || gross === 0n,
    });
    if (payer !== taker) links.push({ a: payer, b: taker, kind: side === "BUY" ? "co_signer" : "proceeds_destination", signature });
  });

  const kind = fills.length ? "trade" : redemptions.length ? "redeem" : "trade";
  return { ...base, kind, fills, events: [...base.events, ...redemptions], links, warnings };
}

export { SCALE };
