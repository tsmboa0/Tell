// Capture the top of a public article (headline, standfirst, date) for the evidence board: headless Chrome at 1280 wide,
// 2x, cookie banners and sticky overlays removed. Usage: node snap-article.mjs <url> <out.png> [height=1000]
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [url, out, hArg, wArg, find, mark] = process.argv.slice(2); const H = Number(hArg || 1000); const W = Number(wArg || 1280);
const prof = mkdtempSync(join(tmpdir(), "tell-art-")); const port = 9500 + Math.floor(Math.random() * 90);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`,
  `--window-size=${W},${H}`, `--user-data-dir=${prof}`, "--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws; for (let i = 0; i < 60; i++) { try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find((x) => x.type === "page"); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(200); }
await new Promise((r) => ws.addEventListener("open", r)); let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: false });
await send("Page.enable"); await send("Page.navigate", { url }); await sleep(12000);
await send("Runtime.evaluate", { expression: `(() => {
  for (const b of [...document.querySelectorAll("button, a")]) { const t = (b.textContent || "").trim().toLowerCase(); if (/^(accept|accept all|i accept|agree|got it|ok|allow all|continue)$/.test(t)) { try { b.click(); } catch {} } }
  for (const el of [...document.querySelectorAll("body *")]) { const s = getComputedStyle(el); if ((s.position === "fixed" || s.position === "sticky") && el.getBoundingClientRect().height < innerHeight * 0.9) el.remove(); }
  document.querySelectorAll("iframe, [id*=cookie], [class*=cookie], [id*=consent], [class*=consent], [class*=paywall], [class*=newsletter], [aria-modal=true]").forEach((e) => e.remove());
  document.documentElement.style.overflow = "auto"; document.body.style.overflow = "auto"; scrollTo(0, 0); return document.title; })()` });
await sleep(1500);
let clip;
if (find) {   // the paragraph containing this text, with a little margin
  const r = await send("Runtime.evaluate", { returnByValue: true, expression: `(() => { const BIG = ${JSON.stringify(find)}.startsWith("!"); const t = ${JSON.stringify(find)}.replace(/^!/, "").toLowerCase();
    const el = [...document.querySelectorAll("p, li, h1, h2, h3, blockquote, span, div, a")].filter((e) => e.textContent.toLowerCase().includes(t) && e.getClientRects().length).sort((a, b) => BIG ? (parseFloat(getComputedStyle(b).fontSize) - parseFloat(getComputedStyle(a).fontSize)) || (a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height) : a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height)[0]; if (!el) return null;
    el.scrollIntoView({ block: "center" }); const b = el.getBoundingClientRect(); return { x: Math.max(0, b.left - 24), y: Math.max(0, b.top - 20), width: b.width + 48, height: b.height + 40 }; })()` });
  clip = r?.result?.value; if (!clip) console.log("text not found:", find); else await sleep(600);
  if (clip) { const r2 = await send("Runtime.evaluate", { returnByValue: true, expression: `(() => { const BIG = ${JSON.stringify(find)}.startsWith("!"); const t = ${JSON.stringify(find)}.replace(/^!/, "").toLowerCase(); const el = [...document.querySelectorAll("p, li, h1, h2, h3, blockquote, span, div, a")].filter((e) => e.textContent.toLowerCase().includes(t) && e.getClientRects().length).sort((a, b) => BIG ? (parseFloat(getComputedStyle(b).fontSize) - parseFloat(getComputedStyle(a).fontSize)) || (a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height) : a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height)[0]; window.__clipEl = el; const b = el.getBoundingClientRect(); return { x: Math.max(0, b.left - 24) + scrollX, y: Math.max(0, b.top - 20) + scrollY, width: b.width + 48, height: b.height + 40, scale: 1 }; })()` }); clip = r2.result.value; }
}
const s = await send("Page.captureScreenshot", clip ? { format: "png", clip } : { format: "png" }); writeFileSync(out, Buffer.from(s.data, "base64"));
if (clip && mark) {   // where the phrase sits inside the clipping, one box per line, in device pixels (2x)
  const one = (m, K) => `(() => { const m = ${JSON.stringify(m)}; const K = ${K};
    const w = document.createTreeWalker(window.__clipEl || document.body, NodeFilter.SHOW_TEXT); let full = "", nodes = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) { nodes.push([n, full.length]); full += n.textContent; }
    const at = full.indexOf(m); if (at < 0) return [];
    const pos = (i) => { let k = nodes.length - 1; while (k > 0 && nodes[k][1] > i) k--; return [nodes[k][0], i - nodes[k][1]]; };
    const rg = document.createRange(); const [a, ao] = pos(at); const [b, bo] = pos(at + m.length); rg.setStart(a, ao); rg.setEnd(b, bo);
    return [...rg.getClientRects()].map((q) => ({ x: q.left + scrollX, y: q.top + scrollY, w: q.width, h: q.height, k: K })); }`;
  const all = [];
  for (const [K, m] of mark.split("||").entries()) { const r = await send("Runtime.evaluate", { returnByValue: true, expression: one(m, K) + ")()" }); all.push(...(r?.result?.value || [])); }
  const boxes = all.map((q) => ({ x: Math.round((q.x - clip.x) * 2), y: Math.round((q.y - clip.y) * 2), w: Math.round(q.w * 2), h: Math.round(q.h * 2), k: q.k })).filter((q) => q.w > 2);
  writeFileSync(out.replace(/\.png$/, ".json"), JSON.stringify({ mark, boxes }));
  console.log("marked", boxes.length, "line(s)");
}
const t = await send("Runtime.evaluate", { expression: "document.title", returnByValue: true }); console.log(out, "·", t?.result?.value);
ws.close(); chrome.kill(); await sleep(400); try { rmSync(prof, { recursive: true, force: true }); } catch {}
