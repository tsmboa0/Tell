// Record scripted walkthroughs of the live Tell app as 1080p clips for the demo video.
// Headless Chrome at 1280x720 (DPR 1.5) films the page with the DevTools screencast; a drawn cursor and click ripple
// show where the action is. Signed-in view without a real account: /api/auth/me answers with a stand-in "Demo" user
// in this browser only, and the ops preview token (read from the server, never printed) is appended to the data
// requests that need a session. Usage: node record.mjs <shot|all> [base=http://localhost:8791]
// Clips land in out/raw/<shot>.mp4.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [which = "all", BASE = "http://localhost:8791"] = process.argv.slice(2);
const TOKEN = execFileSync("ssh", ["-i", `${process.env.HOME}/.ssh/tell_deploy_ed25519`, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "devuser@37.27.190.53",
  "grep -E '^INTEL_PREVIEW_TOKEN=' ~/tell/app/.env | cut -d= -f2-"], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = { id: "demo", name: "Demo", email: null, avatar_url: null, plan: "pro", identities: [{ kind: "google", subject: "demo" }] };

const CURSOR = `(() => {
  try { localStorage.setItem("tell-beta-banner-v1", "hidden"); localStorage.setItem("tell-tour-v2", "done"); } catch {}
  const add = () => {
    if (document.getElementById("__cur")) return;
    const c = document.createElement("div"); c.id = "__cur";
    c.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);transition:none;filter:drop-shadow(0 2px 6px rgba(0,0,0,.6))";
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L9 21z" fill="#fff" stroke="#0B0F14" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    addEventListener("mousemove", (e) => { c.style.transform = "translate(" + (e.clientX - 3) + "px," + (e.clientY - 2) + "px)"; }, true);
    addEventListener("mousedown", (e) => {
      const r = document.createElement("div");
      r.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;width:34px;height:34px;border-radius:50%;border:2px solid #2DD4BF;left:" + (e.clientX - 17) + "px;top:" + (e.clientY - 17) + "px;opacity:.9;transform:scale(.3);transition:transform .45s ease-out,opacity .45s ease-out";
      document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = "scale(1.4)"; r.style.opacity = "0"; }); setTimeout(() => r.remove(), 600);
    }, true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", add); else add();
  // smooth, eased scrolling for the camera
  window.__scrollTo = (y, ms) => new Promise((done) => { const y0 = scrollY, t0 = performance.now(); const e = (k) => (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); scrollTo(0, y0 + (y - y0) * e(k)); k < 1 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); });
})();`;

async function session(name) {
  const prof = mkdtempSync(join(tmpdir(), "tell-rec-")); const port = 9600 + Math.floor(Math.random() * 300);
  const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`,
    "--window-size=1280,720", `--user-data-dir=${prof}`, "--force-color-profile=srgb", "about:blank"], { stdio: "ignore" });
  let ws; for (let i = 0; i < 60; i++) { try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find((x) => x.type === "page"); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(200); }
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pending = new Map(); const frames = [];
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m.error); pending.delete(m.id); return; }
    if (m.method === "Fetch.requestPaused") {
      const u = m.params.request.url;
      if (u.includes("/api/auth/me")) send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify({ user: USER })).toString("base64") });
      else send("Fetch.continueRequest", { requestId: m.params.requestId, url: u + (u.includes("?") ? "&" : "?") + "preview=" + encodeURIComponent(TOKEN) });
    }
    if (m.method === "Page.screencastFrame") { frames.push({ ts: m.params.metadata.timestamp, data: m.params.data }); send("Page.screencastFrameAck", { sessionId: m.params.sessionId }); }
  });
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/auth/me*" }, { urlPattern: "*/api/intel/*" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: CURSOR });
  let mx = 640, my = 360;
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.value;
  const api = {
    async goto(path, settle = 3500) { await send("Page.navigate", { url: BASE + path }); await sleep(settle); },
    wait: sleep, ev,
    async rect(target) {   // a selector, or the first visible element whose text starts with the target
      return ev(`(() => { const t = ${JSON.stringify(target)}; let el = null; try { el = document.querySelector(t); } catch {}
        const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden";
        const starts = (e) => e.textContent.trim().startsWith(t);
        // real controls first (a row containing two buttons must not win), then anything else with that text
        if (!el) el = [...document.querySelectorAll("button,a,[role=button],[tabindex],input")].filter(vis).find(starts);
        if (!el) el = [...document.querySelectorAll("h1,h2,h3,span,div,li,label,p")].filter(vis).find((e) => starts(e) && e.children.length < 8);
        if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, top: b.top + scrollY, w: b.width, h: b.height }; })()`);
    },
    async waitFor(target, ms = 12000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = await api.rect(target); if (r) return r; await sleep(250); } throw new Error(`timed out: ${target}`); },
    async move(x, y, ms = 700) {   // eased cursor path
      const x0 = mx, y0 = my, n = Math.max(2, Math.round(ms / 16));
      for (let i = 1; i <= n; i++) { const k = i / n, e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        mx = x0 + (x - x0) * e; my = y0 + (y - y0) * e; await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: mx, y: my }); await sleep(16); }
    },
    async hover(target, ms = 700) { const r = await api.rect(target); if (!r) throw new Error(`not found: ${target}`); await api.move(r.x, r.y, ms); return r; },
    async click(target, ms = 700) {
      const r = typeof target === "string" ? await api.hover(target, ms) : (await api.move(target.x, target.y, ms), target);
      await sleep(120); await send("Input.dispatchMouseEvent", { type: "mousePressed", x: mx, y: my, button: "left", clickCount: 1 });
      await sleep(70); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: mx, y: my, button: "left", clickCount: 1 }); return r;
    },
    async type(text, cps = 11) { for (const ch of text) { await send("Input.insertText", { text: ch }); await sleep(1000 / cps + Math.random() * 40); } },
    async scrollTo(y, ms = 1400) { await ev(`window.__scrollTo(${y}, ${ms})`); },
    async scrollToEl(target, offset = 90, ms = 1400) { const r = await api.rect(target); if (r) await api.scrollTo(Math.max(0, r.top - offset), ms); },
    // camera zoom done by the page itself (crisp text): scale the body around the target, which stays put on screen
    async zoom(target, scale = 1.45, ms = 900) {
      const r = typeof target === "string" ? await api.rect(target) : target; if (!r) return;
      await ev(`(() => { const b = document.body; b.style.transition = "transform ${ms}ms cubic-bezier(.45,0,.2,1)"; b.style.transformOrigin = "${r.x}px " + (${r.y} + scrollY) + "px"; b.style.transform = "scale(${scale})"; })()`); await sleep(ms);
    },
    async unzoom(ms = 800) { await ev(`(() => { const b = document.body; b.style.transition = "transform ${ms}ms cubic-bezier(.45,0,.2,1)"; b.style.transform = "none"; })()`); await sleep(ms); },
    async film() { await send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 }); },
    async cut() { await send("Page.stopScreencast"); },
  };
  const finish = async () => {
    try { await send("Page.stopScreencast"); } catch {}
    ws.close(); const gone = new Promise((r) => chrome.once("exit", r)); chrome.kill(); await Promise.race([gone, sleep(3000)]);
    try { rmSync(prof, { recursive: true, force: true, maxRetries: 3 }); } catch { /* a leftover temp profile is harmless */ }
    if (frames.length < 2) throw new Error(`${name}: no frames`);
    const dir = mkdtempSync(join(tmpdir(), "tell-clip-")); let list = "ffconcat version 1.0\n";
    frames.forEach((f, i) => { const p = join(dir, `${String(i).padStart(5, "0")}.jpg`); writeFileSync(p, Buffer.from(f.data, "base64"));
      const dur = i < frames.length - 1 ? Math.max(0.001, frames[i + 1].ts - f.ts) : 0.5; list += `file '${p}'\nduration ${dur.toFixed(4)}\n`; });
    list += `file '${join(dir, `${String(frames.length - 1).padStart(5, "0")}.jpg`)}'\n`;
    writeFileSync(join(dir, "list.txt"), list); mkdirSync("out/raw", { recursive: true });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"), "-vf", "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p",
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-movflags", "+faststart", `out/raw/${name}.mp4`]);
    rmSync(dir, { recursive: true, force: true });
    console.log(`out/raw/${name}.mp4: ${frames.length} frames, ${(frames.at(-1).ts - frames[0].ts).toFixed(1)}s`);
  };
  return { api, finish };
}

const MKT = "pm:0x836b850fc838195374862551a36f1c8691d96ff01e58b0a071f0fc1a0e357fb1";   // Presidential Election Winner 2028 (event, $750M, on World)
const SHOTS = {
  // 3. search "fed" from the hero, open the market, the flow map draws, the Activity reading
  async market(a) {
    await a.goto("/", 4500); await a.move(900, 300, 10); await a.film(); await a.wait(800);
    await a.click('input[aria-label="Search markets, perps and wallets"]', 900);
    await a.wait(300); await a.type("presidential election", 10); await a.waitFor("Presidential Election Winner 2028", 15000); await a.wait(900);
    await a.click("Presidential Election Winner 2028", 900); await a.waitFor("Activity", 40000); await a.wait(4200);
    const act = await a.hover("Activity", 900); await a.wait(500); await a.zoom({ x: act.x + 150, y: act.y + 120 }, 1.4, 1000); await a.wait(3200);
    await a.unzoom(800); await a.move(1100, 620, 700); await a.wait(600);
  },
  // 4. a top-skill wallet on the map, its card, Analyze, the wallet page and its style; then Predict on World
  async wallet(a) {
    const scan = `(async () => { const c = document.querySelector("canvas[role=img]"); if (!c) return null; const b = c.getBoundingClientRect(); const hits = [];
      for (let y = Math.max(b.top, 80) + 30; y < Math.min(b.bottom, 700) - 30; y += 12) for (let x = b.left + 30; x < b.right - 30; x += 12) {
        c.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true })); await new Promise((r) => setTimeout(r, 0));
        if (c.className.includes("cursor-pointer")) hits.push({ x, y }); }
      c.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      const nodes = []; const used = new Set();
      hits.forEach((h, i) => { if (used.has(i)) return; const grp = hits.map((g, k) => [g, k]).filter(([g]) => Math.hypot(g.x - h.x, g.y - h.y) < 22);
        grp.forEach(([, k]) => used.add(k)); nodes.push({ x: grp.reduce((s, [g]) => s + g.x, 0) / grp.length, y: grp.reduce((s, [g]) => s + g.y, 0) / grp.length, n: grp.length }); });
      return nodes.sort((p, q) => q.n - p.n).slice(0, 10); })()`;
    const open = async () => { await a.goto(`/m/${encodeURIComponent(MKT)}`, 3000); await a.waitFor("canvas[role=img]", 40000); await a.wait(2500);
      await a.scrollToEl("canvas[role=img]", 120, 10); await a.wait(900); return a.ev(scan); };
    // dry run (not filmed): which wallet is it? warm its page so the filmed click lands on a ready page
    const nodes = await open(); if (!nodes?.length) throw new Error("no node");
    let best = null;
    for (const nd of nodes) {   // open each card and read the trader's rank ("top 3%")
      await a.click({ x: nd.x, y: nd.y }, 10); await a.wait(700);
      const txt = await a.ev(`(() => { const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim().startsWith("Analyze")); return b ? b.closest("div.absolute, [class*=absolute]")?.textContent ?? b.parentElement?.parentElement?.textContent : null; })()`);
      const m = txt && /top (\d+(?:\.\d+)?)%/i.exec(txt); const rank = m ? Number(m[1]) : 999;
      if (!best || rank < best.rank) best = { ...nd, rank };
      await a.click({ x: nd.x, y: nd.y }, 10); await a.wait(200);
    }
    console.log("best node", JSON.stringify(best));
    await a.click({ x: best.x, y: best.y }, 10); await a.wait(900); await a.click("Analyze", 10);
    await a.waitFor("Who is this wallet?", 90000).catch(() => {}); const addr = await a.ev("location.pathname"); console.log("wallet", addr);
    await open();
    await a.move(640, 200, 10); await a.film(); await a.wait(700);
    await a.click({ x: best.x, y: best.y }, 1100); await a.wait(2600);
    await a.click("Analyze", 900); await a.waitFor("Who is this wallet?", 30000).catch(() => {}); await a.wait(400);
    await a.scrollTo(0, 700); await a.wait(1800);
    const st = await a.waitFor("Style", 8000).catch(() => null);
    if (st) { await a.hover("Style", 900); await a.wait(400); await a.zoom({ x: st.x + 120, y: st.y + 90 }, 1.4, 900); await a.wait(2800); await a.unzoom(700); }
    else await a.wait(2500);
    await a.move(900, 500, 600); await a.wait(400);
  },
  async world(a) {
    await a.goto(`/m/${encodeURIComponent(MKT)}`, 6500); await a.move(700, 400, 10); await a.film(); await a.wait(600);
    await a.hover("Predict", 1100).catch(() => a.hover("On World", 1100)); await a.wait(2200);
  },
  // 5. the dashboard: search, where the money is going, both signal feeds
  async dashboard(a) {
    await a.goto("/pulse", 6500); await a.move(900, 250, 10); await a.film(); await a.wait(1200);
    await a.scrollToEl("🔥 Where the money is going right now", 80, 1600); await a.wait(2200);
    await a.hover("Prediction market signals", 900); await a.wait(1400);
    await a.hover("Perps signals", 900); await a.wait(1800);
  },
  // 6. SOL-PERP: liquidation map, then cascade risk
  async perps(a) {
    await a.goto("/p/SOL-PERP", 3000); await a.waitFor("Cascade risk", 60000); await a.wait(2500); await a.move(700, 500, 10); await a.film(); await a.wait(1000);
    const cr = await a.hover("Cascade risk", 1000); await a.wait(400); await a.zoom({ x: cr.x + 120, y: cr.y + 110 }, 1.4, 1000); await a.wait(3400); await a.unzoom(800);
    await a.move(700, 560, 700);
    await a.scrollToEl("Near liquidation", 120, 1600).catch(() => {}); await a.wait(2400);
  },
  // 7. the Ledger: verify a signal in the browser
  async ledger(a) {
    let sid = null;
    for (let i = 0; i < 5 && !sid; i++) { try { const d = await (await fetch(`${BASE}/api/pulse`)).json(); sid = d.signals.find((x) => x.batch_id)?.id ?? d.signals[0].id; } catch { await sleep(3000); } }
    await a.goto("/ledger", 4500); await a.move(700, 500, 10); await a.film(); await a.wait(700);
    await a.click("#sid", 900); await a.type(sid, 14); await a.wait(400); await a.click("Open", 700);
    await a.waitFor("Verify in my browser", 20000); await a.wait(800); await a.scrollToEl("Prove it", 100, 1200); await a.wait(500);
    await a.click("Verify in my browser", 900);
    const ok = await a.waitFor("Verified.", 30000).catch(() => null);
    if (ok) { await a.wait(600); await a.zoom(ok, 1.35, 1000); await a.wait(3200); await a.unzoom(800); } else await a.wait(2500);
  },
  // 5a. the sign-in hand-off screen (needs the local dev server: node record.mjs handoff http://localhost:5199)
  async handoff(a) {
    await a.goto("/", 4000);   // no mouse move: the drawn cursor stays hidden
    await a.ev(`import("/src/lib/auth.ts").then((m) => { m.useAuth.getState().setEntering("in"); return 1; })`); await a.wait(700);
    await a.film(); await a.wait(2600);
    await a.ev(`import("/src/lib/auth.ts").then((m) => { m.useAuth.getState().setEntering("out"); return 1; })`); await a.wait(500);
  },
  // 8. the Models section: slow scroll across the cards
  async models(a) {
    await a.goto("/", 4500); await a.ev(`(() => { const s = document.getElementById("methodology"); scrollTo(0, s.getBoundingClientRect().top + scrollY - 40); })()`); await a.wait(1200);
    await a.move(1180, 660, 10); await a.film(); await a.wait(1200);
    const top = await a.ev(`document.getElementById("methodology").getBoundingClientRect().top + scrollY`);
    await a.scrollTo(top + 420, 6000); await a.wait(1500); await a.scrollTo(top + 760, 5000); await a.wait(1800);
  },
  // 9. the API section typing, then back to the hero
  async api(a) {
    await a.goto("/", 4500); await a.ev(`(() => { const s = document.getElementById("api"); scrollTo(0, s.getBoundingClientRect().top + scrollY - 20); })()`); await a.wait(600);
    await a.move(1180, 660, 10); await a.film(); await a.wait(6500); await a.scrollTo(0, 1800); await a.wait(2500);
  },
};

for (const name of which === "all" ? Object.keys(SHOTS).filter((k) => k !== "handoff") : which.split(",")) {
  const { api, finish } = await session(name);
  try { await SHOTS[name](api); } catch (e) { console.error(`${name}: ${e.message}`); }
  await finish().catch((e) => console.error(e.message));
}
