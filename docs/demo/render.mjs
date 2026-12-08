// Render a deterministic HTML graphic (window.render(t)) to a 1080p MP4: headless Chrome at 1280x720, DPR 1.5,
// one screenshot per frame, then ffmpeg. Usage: node render.mjs <url> <out.mp4> <seconds> [fps=30]
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [url, out, secs, fpsArg] = process.argv.slice(2); const fps = Number(fpsArg || 30); const n = Math.round(Number(secs) * fps);
const prof = mkdtempSync(join(tmpdir(), "tell-render-")); const frames = mkdtempSync(join(tmpdir(), "tell-frames-"));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`, "--window-size=1280,720", `--user-data-dir=${prof}`, "--force-color-profile=srgb", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws; for (let i = 0; i < 60; i++) { try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find((x) => x.type === "page"); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(200); }
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m.error); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
await send("Page.enable"); await send("Page.navigate", { url });
for (let i = 0; i < 100; i++) { const r = await send("Runtime.evaluate", { expression: "typeof window.render === 'function' && document.fonts.status === 'loaded'", returnByValue: true }); if (r?.result?.value) break; await sleep(100); }
await sleep(300);
for (let f = 0; f < n; f++) {
  await send("Runtime.evaluate", { expression: `window.render(${(f / fps).toFixed(4)})` });
  const s = await send("Page.captureScreenshot", { format: "jpeg", quality: 95 });
  writeFileSync(join(frames, `${String(f).padStart(5, "0")}.jpg`), Buffer.from(s.data, "base64"));
}
ws.close(); chrome.kill();
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", join(frames, "%05d.jpg"), "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
rmSync(frames, { recursive: true, force: true }); rmSync(prof, { recursive: true, force: true });
console.log(`${out}: ${n} frames`);
