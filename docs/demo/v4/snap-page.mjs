// Screenshot the first viewport of a Tell page, as a visitor sees it (beta banner and tour dismissed), at 2x.
// Usage: node snap-page.mjs <url> <out.png> [width=1440] [height=900] [waitForSelector] [extraWaitMs=3500]
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [url, out, wArg, hArg, waitSel, extraArg] = process.argv.slice(2);
const W = Number(wArg || 1440), H = Number(hArg || 900), EXTRA = Number(extraArg || 3500);
const prof = mkdtempSync(join(tmpdir(), "tell-snap-")); const port = 9600 + Math.floor(Math.random() * 90);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`,
  `--window-size=${W},${H}`, `--user-data-dir=${prof}`, "--force-color-profile=srgb", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws; for (let i = 0; i < 80; i++) { try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find((x) => x.type === "page"); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(200); }
await new Promise((r) => ws.addEventListener("open", r)); let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m.error); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }))?.result?.value;
try {
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: false });
  await send("Page.enable");
  // a first visit, then the banner and the tour dismissed, as a returning visitor would have them
  await send("Page.navigate", { url }); await sleep(1500);
  await ev(`(() => { try { localStorage.setItem("tell-beta-banner-v1", "hidden"); localStorage.setItem("tell-tour-v2", "done"); } catch {} })()`);
  await send("Page.navigate", { url });
  for (let i = 0; i < 300; i++) { if (await ev(`document.readyState === "complete" && document.fonts.status === "loaded" && ${waitSel ? `!!document.querySelector(${JSON.stringify(waitSel)})` : "true"}`)) break; await sleep(200); }
  await sleep(EXTRA);   // counters, the trade tape and images settle
  const s = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  writeFileSync(out, Buffer.from(s.data, "base64")); console.log(out);
} finally { chrome.kill(); await sleep(300); rmSync(prof, { recursive: true, force: true }); }
