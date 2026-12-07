import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildTree, memoText, rootFromProof } from "../src/merkle.js";

const h = (s: string) => createHash("sha256").update(s).digest("hex");

describe("merkle", () => {
  it("every leaf's proof rebuilds the root, for odd and even sizes", () => {
    for (const n of [1, 2, 3, 5, 8, 13, 100]) {
      const leaves = Array.from({ length: n }, (_, i) => h(`signal-${i}`));
      const { root, proofs } = buildTree(leaves);
      leaves.forEach((leaf, i) => expect(rootFromProof(leaf, proofs[i]!)).toBe(root));
    }
  });

  it("a tampered leaf or proof does not verify", () => {
    const leaves = Array.from({ length: 6 }, (_, i) => h(`s${i}`));
    const { root, proofs } = buildTree(leaves);
    expect(rootFromProof(h("tampered"), proofs[2]!)).not.toBe(root);
    expect(rootFromProof(leaves[2]!, [h("x"), ...proofs[2]!.slice(1)])).not.toBe(root);
  });

  it("writes a stable memo", () => {
    expect(memoText(7, "ab", 3)).toBe("tell:v1:batch:7:root:ab:n:3");
  });
});
