// One-off: re-run the question-text sports fallback on Polymarket markets currently labelled "other".
import pg from "pg";
import { questionCategory } from "../src/model.js";
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const { rows } = await db.query<{ id: string; question: string }>("SELECT id, question FROM markets WHERE venue = 'polymarket' AND category = 'other' AND question IS NOT NULL");
const by = new Map<string, string[]>();
for (const r of rows) { const c = questionCategory(r.question); if (c) by.set(c, [...(by.get(c) ?? []), r.id]); }
for (const [c, ids] of by) for (let i = 0; i < ids.length; i += 5000)
  await db.query("UPDATE markets SET category = $2, updated_at = now() WHERE id = ANY($1)", [ids.slice(i, i + 5000), c]);
console.log("recategorized:", Object.fromEntries([...by].map(([c, ids]) => [c, ids.length])), "of", rows.length);
console.log("examples still other:", rows.filter((r) => !questionCategory(r.question)).slice(0, 8).map((r) => r.question));
await db.end();
