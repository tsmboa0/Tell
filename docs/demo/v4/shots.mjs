// Recorder v2 for video v4: films the real Tell site (through the SSH tunnel) at 2x (1280x680 CSS -> 2560x1360), with a
// sharp cursor, glowing teal outlines drawn inside the page on exactly the element the voice names, and every action
// scheduled to the voice-over's cue sheet (cues.json). For each shot it writes out/v4/raw/<shot>.mp4 (all-intra, 30 fps)
// and <shot>.json: when filming started (voice-over time) and every highlight's time and on-screen box, which the
// browser composite uses to move the camera. Signed-in view without a real account: /api/auth/me answers with a stand-in
// user in this browser only; the ops preview token (read from the server, never printed) unlocks the data requests.
// Usage: node shots.mjs <shot|all> [base=http://localhost:8791]
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [which = "all", BASE = "http://localhost:8791"] = process.argv.slice(2);
const HERE = new URL(".", import.meta.url).pathname;
const OUT = join(HERE, "../out/v4/raw"); mkdirSync(OUT, { recursive: true });
const CUES = JSON.parse(readFileSync(join(HERE, "cues.json"), "utf8"));
const TOKEN = execFileSync("ssh", ["-i", `${process.env.HOME}/.ssh/tell_deploy_ed25519`, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "devuser@37.27.190.53",
  "grep -E '^INTEL_PREVIEW_TOKEN=' ~/tell/app/.env | cut -d= -f2-"], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = { id: "demo", name: "Demo", email: null, avatar_url: null, plan: "pro", identities: [{ kind: "google", subject: "demo" }] };
const W = 1280, H = 680;

// injected into every page: the cursor, click ripples, outlines and smooth scrolling
const PAGE = `(() => {
  try { localStorage.setItem("tell-beta-banner-v1", "hidden"); localStorage.setItem("tell-tour-v2", "done"); } catch {}
  const css = \`#__cur{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45))}
    .__hl{position:absolute;z-index:2147483600;pointer-events:none;border:2px solid #2DD4BF;border-radius:11px;opacity:0;
      box-shadow:0 0 0 4px rgba(45,212,191,.16),0 0 28px 4px rgba(45,212,191,.45),inset 0 0 18px rgba(45,212,191,.12);
      transition:opacity .22s ease-out, transform .32s cubic-bezier(.2,.9,.3,1.2)}
    .__hl.on{opacity:1;animation:__pulse 1.6s ease-in-out .35s infinite}
    @keyframes __pulse{50%{box-shadow:0 0 0 6px rgba(45,212,191,.10),0 0 40px 8px rgba(45,212,191,.55),inset 0 0 22px rgba(45,212,191,.16)}}
    .__rip{position:fixed;z-index:2147483646;pointer-events:none;width:30px;height:30px;border-radius:50%;border:2px solid rgba(45,212,191,.9);
      transform:scale(.3);opacity:.95;transition:transform .42s ease-out,opacity .42s ease-out}\`;
  const add = () => {
    if (document.getElementById("__cur")) return;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    const c = document.createElement("div"); c.id = "__cur";
    c.innerHTML = '<svg width="20" height="26" viewBox="0 0 20 26"><path d="M1.5 1.5 L1.5 21 L6.4 16.6 L9.6 24 L12.9 22.6 L9.8 15.4 L16.4 15.1 Z" fill="#0B0F14" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    addEventListener("mousemove", (e) => { c.style.transform = "translate(" + (e.clientX - 1.5) + "px," + (e.clientY - 1.5) + "px)"; }, true);
    addEventListener("mousedown", (e) => { const r = document.createElement("div"); r.className = "__rip"; r.style.left = (e.clientX - 15) + "px"; r.style.top = (e.clientY - 15) + "px";
      document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = "scale(1.5)"; r.style.opacity = "0"; }); setTimeout(() => r.remove(), 520); }, true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", add); else add();
  // find: a CSS selector, or "text=..." (first visible element, SVG text included, whose own text starts with it)
  window.__find = (q) => {
    if (!q.startsWith("text=")) { try { return document.querySelector(q); } catch { return null; } }
    const t = q.slice(5); const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden";
    const starts = (e) => (e.textContent || "").trim().startsWith(t);
    return [...document.querySelectorAll("button,a,[role=button],[tabindex],input")].filter(vis).find(starts)
      || [...document.querySelectorAll("text,h1,h2,h3,span,div,li,label,p,dt,dd")].filter(vis).find((e) => starts(e) && e.children.length < 8) || null;
  };
  window.__rect = (q) => { const e = window.__find(q); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, sx: scrollX, sy: scrollY }; };
  window.__hls = [];
  window.__hl = (q, pad = 8, keep = false, up = 0) => {
    let e = window.__find(q); if (!e) return null; for (let i = 0; i < up && e.parentElement; i++) e = e.parentElement;
    if (!keep) window.__unhl();
    const b = e.getBoundingClientRect(); const d = document.createElement("div"); d.className = "__hl";
    Object.assign(d.style, { left: (b.left + scrollX - pad) + "px", top: (b.top + scrollY - pad) + "px", width: (b.width + 2 * pad) + "px", height: (b.height + 2 * pad) + "px", transform: "scale(1.05)" });
    document.body.appendChild(d); requestAnimationFrame(() => { d.classList.add("on"); d.style.transform = "scale(1)"; }); window.__hls.push(d);
    return { x: b.left - pad, y: b.top - pad, w: b.width + 2 * pad, h: b.height + 2 * pad };
  };
  window.__unhl = () => { for (const d of window.__hls) { d.classList.remove("on"); d.style.opacity = "0"; setTimeout(() => d.remove(), 300); } window.__hls = []; };
  window.__scrollTo = (y, ms) => new Promise((done) => { const y0 = scrollY, t0 = performance.now(); const e = (k) => (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); scrollTo(0, y0 + (y - y0) * e(k)); k < 1 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); });
})();`;

async function session(name) {
  const prof = mkdtempSync(join(tmpdir(), "tell-shot-")); const port = 9300 + Math.floor(Math.random() * 300);
  const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`,
    `--window-size=${W},${H}`, `--user-data-dir=${prof}`, "--force-color-profile=srgb", "about:blank"], { stdio: "ignore" });
  let ws; for (let i = 0; i < 80; i++) { try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find((x) => x.type === "page"); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(200); }
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pending = new Map(); const frames = []; let filming = false;
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m.error); pending.delete(m.id); return; }
    if (m.method === "Fetch.requestPaused") {
      const u = m.params.request.url;
      if (u.includes("/api/auth/me")) send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify({ user: USER })).toString("base64") });
      else send("Fetch.continueRequest", { requestId: m.params.requestId, url: u + (u.includes("?") ? "&" : "?") + "preview=" + encodeURIComponent(TOKEN) });
    }
    if ((m.method === "Page.frameNavigated" && !m.params.frame.parentId) || m.method === "Page.navigatedWithinDocument") {
      const u = m.params.frame ? m.params.frame.url : m.params.url;
      if (filming && u && u.startsWith(BASE)) events.push({ t: (Date.now() - t0) / 1000, kind: "url", path: u.slice(BASE.length).split("?")[0] });
    }
    if (m.method === "Page.screencastFrame") { if (filming) frames.push({ ts: m.params.metadata.timestamp, data: m.params.data }); send("Page.screencastFrameAck", { sessionId: m.params.sessionId }); }
  });
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: false });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/auth/me*" }, { urlPattern: "*/api/intel/*" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE });
  let mx = W * 0.62, my = H * 0.55, t0 = 0, skipping = false, skippedMs = 0; const events = [];
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.value;
  const a = {
    ev, sleep,
    async goto(path, wait = 0) { await send("Page.navigate", { url: BASE + path }); if (wait) await sleep(wait); },
    async waitFor(q, ms = 20000) { const s = Date.now(); while (Date.now() - s < ms) { const r = await ev(`window.__rect && window.__rect(${JSON.stringify(q)})`); if (r && r.w > 0) return r; await sleep(150); } throw new Error(`timed out: ${q}`); },
    rect: (q) => ev(`window.__rect(${JSON.stringify(q)})`),
    // human-like: quick start, gentle landing; duration from distance
    async move(x, y, ms) {
      const d = Math.hypot(x - mx, y - my); ms = ms ?? Math.max(220, Math.min(560, 160 + d * 0.55));
      const x0 = mx, y0 = my, s0 = Date.now();
      for (;;) { const k = Math.min(1, (Date.now() - s0) / ms), e = 1 - Math.pow(1 - k, 3); mx = x0 + (x - x0) * e; my = y0 + (y - y0) * e;
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: mx, y: my }); if (k >= 1) break; await sleep(10); }
    },
    async hover(q, ms) { const r = await a.waitFor(q, 8000); await a.move(r.x + r.w / 2, r.y + r.h / 2, ms); return r; },
    async click(q, ms) {
      const r = typeof q === "string" ? await a.hover(q, ms) : (await a.move(q.x, q.y, ms), q);
      await sleep(90); if (filming && !skipping) events.push({ t: (Date.now() - t0) / 1000, kind: "click" }); await send("Input.dispatchMouseEvent", { type: "mousePressed", x: mx, y: my, button: "left", clickCount: 1 });
      await sleep(60); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: mx, y: my, button: "left", clickCount: 1 }); return r;
    },
    async type(text, cps = 16) { for (const ch of text) { if (filming && !skipping) events.push({ t: (Date.now() - t0) / 1000, kind: "key" }); await send("Input.insertText", { text: ch }); await sleep(1000 / cps + Math.random() * 35); } },
    async scrollTo(y, ms = 900) { await ev(`window.__scrollTo(${y}, ${ms})`); },
    async scrollToEl(q, offset = 110, ms = 900) { const r = await a.waitFor(q, 8000); await a.scrollTo(Math.max(0, r.y + r.sy - offset), ms); },
    // a glowing outline on the element, logged for the camera
    async hl(q, opts = {}) {
      const b = await ev(`window.__hl(${JSON.stringify(q)}, ${opts.pad ?? 8}, ${!!opts.keep}, ${opts.up ?? 0})`);
      if (!b) { console.warn(`  (no element for highlight: ${q})`); return null; }
      events.push({ t: (Date.now() - t0) / 1000, want: a.want ?? null, kind: "hl", q, box: b, zoom: opts.zoom ?? 1.35, hold: opts.hold ?? 2.2, force: !!opts.force });
      return b;
    },
    async unhl() { await ev("window.__unhl()"); },
    // a stretch the edit cuts out (typing, loading): the composite jumps from its start to its end
    async skip(fn) { const s0 = Date.now(); events.push({ t: (s0 - t0) / 1000, kind: "skip-start" }); skipping = true;
      try { await fn(); } finally { skipping = false; await sleep(120); skippedMs += Date.now() - s0; events.push({ t: (Date.now() - t0) / 1000, kind: "skip-end" }); } },
    mark(kind, extra = {}) { events.push({ t: (Date.now() - t0) / 1000, kind, ...extra }); },
    async film(startCue) { await send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W * 2, maxHeight: H * 2, everyNthFrame: 1 }); filming = true; t0 = Date.now(); a.vo0 = startCue; },
    // wait until a voice-over cue (absolute seconds), relative to when filming started
    async at(cue, offset = 0) { const target = (CUES[cue] + offset - a.vo0) * 1000; a.want = (target + skippedMs) / 1000; const wait = t0 + skippedMs + target - Date.now(); if (wait > 0) await sleep(wait); else if (wait < -400) console.warn(`  late by ${(-wait / 1000).toFixed(1)}s at "${cue}"`); },
  };
  const finish = async (endCue) => {
    filming = false; try { await send("Page.stopScreencast"); } catch {}
    ws.close(); const gone = new Promise((r) => chrome.once("exit", r)); chrome.kill(); await Promise.race([gone, sleep(3000)]);
    try { rmSync(prof, { recursive: true, force: true, maxRetries: 3 }); } catch {}
    if (frames.length < 2) throw new Error(`${name}: no frames`);
    const dir = mkdtempSync(join(tmpdir(), "tell-shotf-")); let list = "ffconcat version 1.0\n";
    frames.forEach((f, i) => { const p = join(dir, `${String(i).padStart(5, "0")}.jpg`); writeFileSync(p, Buffer.from(f.data, "base64"));
      const dur = i < frames.length - 1 ? Math.max(0.001, frames[i + 1].ts - f.ts) : 0.5; list += `file '${p}'\nduration ${dur.toFixed(4)}\n`; });
    list += `file '${join(dir, `${String(frames.length - 1).padStart(5, "0")}.jpg`)}'\n`;
    writeFileSync(join(dir, "list.txt"), list);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"), "-vf", `fps=30,scale=${W * 2}:${H * 2}:flags=lanczos,format=yuv420p`,
      "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-g", "1", "-movflags", "+faststart", join(OUT, `${name}.mp4`)]);
    rmSync(dir, { recursive: true, force: true });
    // the browser composite shows the recording from (voice-over time) vo0, with the camera following the highlights
    const firstTs = frames[0].ts; let shift = (firstTs * 1000 - t0) / 1000;   // first frame vs film() call (wall clock)
    if (!(Math.abs(shift) < 5)) shift = 0;
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ vo0: a.vo0 + shift, end: CUES[endCue], dur: frames.at(-1).ts - firstTs, events: events.map((e) => ({ ...e, t: e.t - shift })) }, null, 1));
    console.log(`${name}: ${frames.length} frames, ${(frames.at(-1).ts - firstTs).toFixed(1)}s, ${events.filter((e) => e.kind === "hl").length} highlights`);
  };
  return { a, finish };
}

// a dark empty page, so the take never opens on the previous page
const send_blank = async (a) => { await a.ev(`location.href = "data:text/html,<body style='margin:0;background:#0B0F14'></body>"`); await a.sleep(700); };
const MKT = "pm:0x836b850fc838195374862551a36f1c8691d96ff01e58b0a071f0fc1a0e357fb1";   // Presidential Election Winner 2028
const SHOTS = {
  // sections 2-4 in one continuous take: the homepage loads, the counters, search, the market, a wallet, Predict on World
  async tour(a) {
    // dry run, not filmed: find the best-ranked wallet on the map (prefer one in a linked group) and warm its page
    await a.goto(`/m/${encodeURIComponent(MKT)}`); await a.waitFor("canvas[role=img]", 60000); await a.sleep(3000);
    // the take switches to the next outcome on camera (that replays the map's burst), so pick the wallet on that map
    await a.scrollToEl('[aria-label="Next outcome"]', 150, 10); await a.sleep(400);
    await a.click('[aria-label="Next outcome"]', 10); await a.sleep(3500);
    console.log("  map outcome:", await a.ev(`document.querySelector('[aria-label="Next outcome"]').parentElement.textContent.trim().slice(0, 40)`));
    await a.scrollToEl("canvas[role=img]", 90, 10); await a.sleep(800);
    const nodes = await a.ev(`(async () => { const c = document.querySelector("canvas[role=img]"); const b = c.getBoundingClientRect(); const hits = [];
      for (let y = Math.max(b.top, 60) + 24; y < Math.min(b.bottom, ${H}) - 24; y += 11) for (let x = b.left + 24; x < b.right - 24; x += 11) {
        c.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true })); await new Promise((r) => setTimeout(r, 0));
        if (c.className.includes("cursor-pointer")) hits.push({ x, y }); }
      c.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      const nodes = []; const used = new Set();
      hits.forEach((h, i) => { if (used.has(i)) return; const g = hits.map((q, k) => [q, k]).filter(([q]) => Math.hypot(q.x - h.x, q.y - h.y) < 22); g.forEach(([, k]) => used.add(k));
        nodes.push({ x: g.reduce((s, [q]) => s + q.x, 0) / g.length, y: g.reduce((s, [q]) => s + q.y, 0) / g.length, n: g.length, sy: scrollY }); });
      return nodes.sort((p, q) => q.n - p.n).slice(0, 30); })()`);
    let best = null;
    for (const nd of nodes) {
      await a.click({ x: nd.x, y: nd.y }, 10); await a.sleep(650);
      const txt = await a.ev(`(() => { const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim().startsWith("Analyze")); return b ? (b.closest("[class*=absolute]") || b.parentElement.parentElement).textContent : ""; })()`);
      const m = /top (\d+(?:\.\d+)?)%/i.exec(txt || ""); const rank = m ? Number(m[1]) : 999; const linked = /linked group/i.test(txt || "");
      const score = linked && rank <= 25 ? rank - 100 : rank;   // the take shows its linked group
      if (!best || score < best.score) best = { ...nd, rank, linked, score };
      await a.click({ x: nd.x, y: nd.y }, 10); await a.sleep(200);
    }
    console.log("  best wallet node:", JSON.stringify(best));
    await a.click({ x: best.x, y: best.y }, 10); await a.sleep(800); await a.click("text=Analyze", 10); await a.waitFor("text=Who is this wallet?", 60000);
    console.log("  wallet:", await a.ev("location.pathname")); await a.sleep(1500);

    // filmed: starts as the page loads (the address bar typing is drawn by the composite just before)
    await a.ev(`Promise.all(["presidential", "presidential election"].map((q) => fetch("/api/intel/search?q=" + encodeURIComponent(q)).then((r) => r.text())))`);
    await send_blank(a); await a.film(CUES["It reads every trade"] + 1.7); await a.goto("/");
    await a.sleep(500); await a.skip(() => a.waitFor('[data-demo="stat-trades"]', 60000)); await a.move(W * 0.72, H * 0.42, 10);
    await a.at("Eighty million trades", -0.15); await a.hl('[data-demo="stat-trades"]', { pad: 7, zoom: 1.5 });
    await a.at("One and a half million wallets", -0.15); await a.hl('[data-demo="stat-wallets"]', { pad: 7, zoom: 1.5 });
    await a.at("Search any market", -0.1); await a.unhl();
    await a.click('input[aria-label="Search markets, perps and wallets"]', 300); await a.type("presidential election", 30);
    await a.skip(() => a.waitFor("text=Presidential Election Winner 2028", 40000)); await a.sleep(100);
    await a.click("text=Presidential Election Winner 2028", 300); await a.sleep(150);
    await a.skip(() => a.waitFor('[data-demo="flow-legend"]', 60000));
    await a.at("The flow map shows", -0.3); await a.scrollToEl('[aria-label="Next outcome"]', 150, 700);
    await a.hover('[aria-label="Next outcome"]', 380); await a.sleep(250); await a.click('[aria-label="Next outcome"]', 10);
    await a.sleep(150); await a.hl("canvas[role=img]", { pad: 4, zoom: 1.3, hold: 1.4, force: true });
    await a.at("its side, its skill", -0.55); await a.scrollToEl('[data-demo="flow-legend"]', 560, 450); await a.hl('[data-demo="flow-legend"]', { pad: 6, zoom: 1.45 });
    await a.at("When proven wallets", -0.1); await a.scrollTo(0, 700);
    if (!(await a.hl('[data-demo="read-result"]', { pad: 6, zoom: 1.4 }))) await a.hl("text=Signal strength", { pad: 6, zoom: 1.4, up: 3 });
    await a.at("And a machine-learning model", 0.2); await a.hover("text=Activity", 420); await a.sleep(250); await a.hl("text=Activity", { pad: 6, zoom: 1.45, hold: 3.2 });
    await a.at("Click any wallet", -1.0); await a.unhl(); await a.scrollToEl("canvas[role=img]", 90, 500);
    const sy = await a.ev("scrollY"); const dy = (best.sy ?? sy) - sy;
    await a.at("Click any wallet", 0.3); await a.click({ x: best.x, y: best.y + dy }, 360); await a.sleep(200);
    // its card on the map: the record (skill, PnL, entry), then its linked group: the wallets it moves with, lit on the map
    // (Polymarket wallets have no ownership clusters, so the wallet page can't show this one)
    await a.at("its record", -0.2); await a.hl('[data-demo="node-skill"]', { pad: 8, zoom: 1.5, hold: 1.3, up: 1 });
    await a.at("the wallets it moves with", -0.1);
    if (!(await a.hl("text=linked group", { pad: 5, zoom: 1.1, hold: 1.0 }))) await a.hl('[data-demo="node-trades"]', { pad: 6, zoom: 1.3, hold: 1.0 });
    await a.at("what kind of trader", -0.55); await a.unhl(); await a.click("text=Analyze", 200); await a.sleep(60);
    await a.skip(async () => { await a.waitFor('[data-demo="wallet-pnl"]', 60000); await a.scrollTo(0, 10); });
    await a.hover("text=Style", 180); await a.hl("text=Style", { pad: 6, zoom: 1.45, hold: 1.6 });
    await a.at("Then act on it", 0.1); await a.unhl(); await a.ev("history.back()"); await a.skip(async () => { await a.waitFor("text=Predict", 60000); await a.scrollTo(0, 10); await a.sleep(150); });
    await a.sleep(200); await a.hover("text=Predict", 420); await a.hl("text=Predict", { pad: 6, zoom: 1.45, hold: 2.0 });
    await a.at("Then act on it", 2.0); await a.click("text=Predict", 10); await a.sleep(300);   // "in one click", before chapter 03
    await a.at("The dashboard is the live picture", -0.6);
    return "The dashboard is the live picture";
  },
  // section 5: the dashboard's money flow and the signal feeds
  async dash(a) {
    await a.goto("/pulse"); await a.waitFor("text=🔥 Where the money is going right now", 60000); await a.sleep(2500);
    await a.scrollToEl("text=🔥 Where the money is going right now", 70, 10); await a.sleep(900);
    await a.move(W * 0.55, H * 0.6, 10); await a.film(CUES["The dashboard is the live picture"] - 0.3);
    await a.at("money flowing from", -0.1); await a.hl("text=Top-skill wallets", { pad: 6, zoom: 1.4, hold: 0.9 });
    await a.at("money flowing from", 1.25); await a.hl("text=Fresh wallets", { pad: 6, zoom: 1.4, hold: 0.8 });
    await a.at("money flowing from", 2.2); await a.hl("text=The crowd", { pad: 6, zoom: 1.4, hold: 0.9 });
    await a.at("into each market", 0); await a.unhl();
    await a.at("every signal as it fires", -0.2); await a.hl('[data-tour="pm-signals"]', { pad: 6, zoom: 1.35, hold: 1.4 });
    await a.at("every signal as it fires", 1.1); await a.hl('[data-tour="perp-signals"]', { pad: 6, zoom: 1.35, hold: 1.2 });
    await a.at("In October 2025", -0.2);
    return "In October 2025";
  },
  // section 7: SOL-PERP's liquidation map and cascade risk
  async perps(a) {
    await a.goto("/p/SOL-PERP"); await a.waitFor("text=Cascade risk", 60000); await a.sleep(2500);
    await a.scrollToEl("text=Near liquidation", 120, 10); await a.sleep(600);
    await a.move(W * 0.45, H * 0.55, 10); await a.film(CUES["Tell maps where"] - 0.3);
    await a.at("Tell maps where", 0.4); await a.hl("text=Near liquidation", { pad: 10, zoom: 1.25, hold: 1.4 });
    await a.at("Tell maps where", 1.7); await a.hl("text=Liquidation map", { pad: 10, zoom: 1.25, hold: 1.2 });
    await a.at("and a model reads", -0.6); await a.unhl(); await a.scrollTo(0, 700);
    await a.hover("text=Cascade risk", 400); await a.sleep(200); await a.hl("text=Cascade risk", { pad: 6, zoom: 1.4, hold: 3.6 });
    await a.at("A signal you can edit", -0.2);
    return "A signal you can edit";
  },
  // section 8: the Ledger, then a signal verified in the browser
  async ledger(a) {
    let sid = null;
    for (let i = 0; i < 5 && !sid; i++) { try { const d = await (await fetch(`${BASE}/api/pulse`)).json(); sid = d.signals.find((x) => x.batch_id)?.id ?? d.signals[0].id; } catch { await a.sleep(2000); } }
    await a.goto(`/signals/${sid}`); await a.waitFor("text=Verify in my browser", 60000); await a.sleep(800);   // warm
    await a.goto("/ledger"); await a.waitFor("text=Receipts", 60000); await a.sleep(2000);
    await a.move(W * 0.5, H * 0.62, 10); await a.film(CUES["A signal you can edit"] - 0.3);
    await a.at("Every Tell signal is written", 0); await a.hl("text=Every signal is hashed", { pad: 8, zoom: 1.45, hold: 2.6 });
    await a.at("graded in public", -0.3); await a.scrollToEl("text=Receipts", 90, 700); await a.hl("text=Receipts", { pad: 10, zoom: 1.2, hold: 1.5 });
    await a.at("graded in public", 1.7); await a.unhl();
    await a.skip(async () => { await a.scrollTo(0, 300); await a.click("#sid", 200); await a.type(sid, 40); await a.click("text=Open", 200);
      await a.waitFor("text=Verify in my browser", 20000); await a.scrollToEl("text=Prove it", 90, 10); await a.sleep(300); await a.move(W * 0.4, H * 0.75, 10); });
    // the click, then (cut over the proof fetch and the Solana lookup) the three checks, each lit on the words
    await a.at("Anyone can check it", -0.5); await a.click("text=Verify in my browser", 380);
    await a.skip(() => a.waitFor("text=Root is in the Solana", 20000).catch(() => {}));
    await a.sleep(150); await a.hl("text=Payload hashes", { pad: 6, keep: false, zoom: 1.4, hold: 0.6 });
    await a.sleep(450); await a.hl("text=Merkle proof", { pad: 6, zoom: 1.4, hold: 0.6 });
    await a.sleep(450); await a.hl("text=Root is in the Solana", { pad: 6, zoom: 1.4, hold: 1.2 });
    await a.at("Underneath Tell is machine learning", -0.2);
    return "Underneath Tell is machine learning";
  },
  // section 9: the homepage's Models section, every number where it lives
  async models(a) {
    await a.goto("/"); await a.waitFor("#methodology", 60000); await a.sleep(1500);
    await a.scrollToEl('[data-demo="trained"]', 150, 10); await a.sleep(1200);
    await a.move(W * 0.8, H * 0.8, 10); await a.film(CUES["Underneath Tell is machine learning"] - 0.3);
    await a.at("Underneath Tell is machine learning", 1.2); await a.hl('[data-demo="trained"]', { pad: 8, zoom: 1.15, hold: 1.6 });
    await a.at("eleven million", -0.1); await a.hl('[data-demo="trained-resolved"]', { pad: 8, zoom: 1.55, hold: 1.5 });
    await a.at("seven hundred thousand", -0.1); await a.hl('[data-demo="trained-perps"]', { pad: 8, zoom: 1.55, hold: 1.6 });
    await a.at("Every model is tested", 0); await a.hl('[data-demo="tested-later"]', { pad: 7, zoom: 1.5, hold: 1.8 });
    await a.at("goes live only if", 0); await a.hl('[data-demo="beats-rules"]', { pad: 7, zoom: 1.5, hold: 1.4 });
    await a.at("Three did", -0.3); await a.unhl(); await a.scrollToEl('[data-demo="model-anom"]', 160, 800);
    await a.at("Cascade risk caught", -0.4); await a.scrollToEl('[data-demo="model-cascade"]', 330, 700); await a.hl('[data-demo="model-cascade"]', { pad: 6, zoom: 1.45, hold: 3.6 });
    await a.at("Anomaly alerts", -0.5); await a.scrollToEl('[data-demo="model-anom"]', 160, 600); await a.hl('[data-demo="model-anom"]', { pad: 6, zoom: 1.45, hold: 3.4 });
    await a.at("And trader styles", -0.1); await a.hl('[data-demo="model-style"]', { pad: 6, zoom: 1.45, hold: 2.4 });
    await a.at("Two didn't beat", -0.4); await a.unhl(); await a.scrollToEl('[data-demo="model-uf"]', 160, 700);
    await a.hl('[data-demo="model-uf"]', { pad: 6, zoom: 1.3, hold: 1.6, keep: true });
    await a.at("Two didn't beat", 1.3); await a.scrollToEl('[data-demo="model-est"]', 330, 600); await a.hl('[data-demo="model-est"]', { pad: 6, zoom: 1.3, hold: 1.6 });
    await a.at("This is version one", 0); await a.unhl(); await a.scrollToEl("#methodology", 40, 1400);
    await a.at("The next time something big happens", -0.2);
    return "The next time something big happens";
  },
};

for (const name of which === "all" ? Object.keys(SHOTS) : which.split(",")) {
  console.log(`== ${name}`);
  const { a, finish } = await session(name);
  let end = null;
  try { end = await SHOTS[name](a); } catch (e) { console.error(`${name}: ${e.message}`); }
  await finish(end).catch((e) => console.error(e.message));
}
