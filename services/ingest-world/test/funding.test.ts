import { describe, expect, it } from "vitest";
import { inboundFunding } from "../src/funding.js";
import type { RpcTransaction } from "@tell/world-decoder";

const tx = (o: Partial<{ signers: string[]; others: string[]; pre: number[]; post: number[]; tokens: Array<[number, string, string, string, string]>; programs: string[] }>): RpcTransaction => ({
  slot: 1, blockTime: 1_800_000_000,
  transaction: { signatures: ["sig1"], message: {
    accountKeys: [...(o.signers ?? []).map((p) => ({ pubkey: p, signer: true, writable: true })), ...(o.others ?? []).map((p) => ({ pubkey: p, signer: false, writable: true }))],
    instructions: (o.programs ?? ["11111111111111111111111111111111"]).map((programId) => ({ programId })) } },
  meta: { err: null, fee: 5000, preBalances: o.pre ?? [], postBalances: o.post ?? [],
    preTokenBalances: (o.tokens ?? []).map(([i, mint, owner, pre]) => ({ accountIndex: i, mint, owner, uiTokenAmount: { amount: pre, decimals: 6 } })),
    postTokenBalances: (o.tokens ?? []).map(([i, mint, owner, , post]) => ({ accountIndex: i, mint, owner, uiTokenAmount: { amount: post, decimals: 6 } })),
  } as never,
});
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

describe("inboundFunding", () => {
  it("records SOL sent by another signer", () => {
    const e = inboundFunding(tx({ signers: ["F"], others: ["W"], pre: [10e9, 0], post: [8.5e9, 1.5e9] }), "W");
    expect(e).toEqual([{ funder: "F", asset: "SOL", amount: 1.5, signature: "sig1", blockTime: 1_800_000_000 }]);
  });
  it("records USDC from the owner whose balance dropped", () => {
    const e = inboundFunding(tx({ signers: ["X"], others: ["W", "F"], tokens: [[3, USDC, "W", "0", "35000000"], [4, USDC, "F", "50000000", "15000000"]] }), "W");
    expect(e[0]).toMatchObject({ funder: "F", asset: "USDC", amount: 35 });
  });
  it("ignores the wallet's own transactions and World trades", () => {
    expect(inboundFunding(tx({ signers: ["W"], pre: [0], post: [1e9] }), "W")).toEqual([]);
    expect(inboundFunding(tx({ signers: ["F"], others: ["W"], pre: [1e9, 0], post: [0, 1e9], programs: ["prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM"] }), "W")).toEqual([]);
  });
});
