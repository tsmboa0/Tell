// Render a deterministic HTML scene (window.render(t), window.ready) to 1080p: headless Chrome at 1280x720, DPR 1.5.
// Usage: node render.mjs <url> <out.mp4> <seconds> [fps=30]      (video)
//        node render.mjs <url> <prefix> --stills 1.5,6,12           (PNG stills at those times)
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [url, out, a3, a4] = process.argv.slice(2);
const stills = a3 === "--stills" ? a4.split(",").map(Number) : null;
const fps = stills ? 30 : Number(a4 || 30); const n = stills ? 0 : Math.round(Number(a3) * fps);
const prof = mkdtempSync(join(tmpdir(), "tell-v4-")); const frames = mkdtempSync(join(tmpdir(), "tell-v4f-"));
const port = 9700 + Math.floor(Math.random() * 250);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`, "--window-size=1280,720",
  `--user-data-dir=${prof}`, "--force-color-profile=srgb", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws; for (let i = 0; i < 80; i++) { try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find((x) => x.type === "page"); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(200); }
await new Promise((r) => ws.addEventListener("open", r)); let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m.error); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
await send("Page.enable"); await send("Page.navigate", { url });
for (let i = 0; i < 300; i++) { const r = await send("Runtime.evaluate", { expression: "window.ready === true && document.fonts.status === 'loaded'", returnByValue: true }); if (r?.result?.value) break; await sleep(100); }
await sleep(300);
const shoot = async (t, file, fmt = "jpeg") => {
  await send("Runtime.evaluate", { expression: `Promise.resolve(window.render(${t.toFixed(4)}))`, awaitPromise: true });
  const s = await send("Page.captureScreenshot", fmt === "png" ? { format: "png" } : { format: "jpeg", quality: 95 }); writeFileSync(file, Buffer.from(s.data, "base64"));
};
if (stills) { for (const t of stills) await shoot(t, `${out}-${t}.png`, "png"); }
else {
  for (let f = 0; f < n; f++) await shoot(f / fps, join(frames, `${String(f).padStart(5, "0")}.jpg`));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", join(frames, "%05d.jpg"), "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
}
ws.close(); chrome.kill(); await sleep(300);
try { rmSync(frames, { recursive: true, force: true }); rmSync(prof, { recursive: true, force: true }); } catch {}
console.log(stills ? `${out}-*.png (${stills.length} stills)` : `${out}: ${n} frames`);
