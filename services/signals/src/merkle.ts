// Merkle tree over signal payload hashes (PLAN.md §16). Sorted-pair sha256, so a proof is just the list of siblings.
// Pure and dependency-free so the verifier can run anywhere (browser included).
import { createHash } from "node:crypto";

const sha = (b: Buffer) => createHash("sha256").update(b).digest();
const hexToBuf = (h: string) => Buffer.from(h, "hex");

function parent(a: Buffer, b: Buffer): Buffer {
  return Buffer.compare(a, b) <= 0 ? sha(Buffer.concat([a, b])) : sha(Buffer.concat([b, a]));
}

/** Root and per-leaf proofs. Leaves are 32-byte hex hashes; order is preserved for indexes. */
export function buildTree(leavesHex: string[]): { root: string; proofs: string[][] } {
  if (!leavesHex.length) throw new Error("empty tree");
  let level: Buffer[] = leavesHex.map(hexToBuf);
  const proofs: string[][] = leavesHex.map(() => []);
  let positions = leavesHex.map((_, i) => i);       // where each original leaf sits at the current level
  while (level.length > 1) {
    const next: Buffer[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? parent(level[i]!, level[i + 1]!) : level[i]!);
    positions = positions.map((pos, leaf) => {
      const sib = pos % 2 === 0 ? pos + 1 : pos - 1;
      if (sib < level.length) proofs[leaf]!.push(level[sib]!.toString("hex"));   // odd node out: promoted, no sibling
      return Math.floor(pos / 2);
    });
    level = next;
  }
  return { root: level[0]!.toString("hex"), proofs };
}

/** Recompute the root from a leaf and its proof. */
export function rootFromProof(leafHex: string, proof: string[]): string {
  let acc: Buffer = hexToBuf(leafHex);
  for (const sib of proof) acc = parent(acc, hexToBuf(sib));
  return acc.toString("hex");
}

export function memoText(batchId: number, root: string, n: number): string {
  return `tell:v1:batch:${batchId}:root:${root}:n:${n}`;
}
