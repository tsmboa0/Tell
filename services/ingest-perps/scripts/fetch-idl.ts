// Fetch an Anchor program's on-chain IDL and save it (idl/<name>.json).  tsx scripts/fetch-idl.ts <programId> <name>
import { writeFileSync } from "node:fs";
import { AnchorProvider, Program, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
const [pid, name] = process.argv.slice(2);
const conn = new Connection(`https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`, "confirmed");
const provider = new AnchorProvider(conn, new Wallet(Keypair.generate()), {});
const idl = await Program.fetchIdl(new PublicKey(pid!), provider);
if (!idl) { console.log("no on-chain IDL"); process.exit(1); }
writeFileSync(new URL(`../idl/${name}.json`, import.meta.url), JSON.stringify(idl, null, 1));
const i = idl as any;
console.log(name, "format:", i.address ? "new (0.30+)" : "legacy", "| instructions:", i.instructions?.length, "| events:", (i.events ?? []).map((e: any) => e.name).join(", "));
