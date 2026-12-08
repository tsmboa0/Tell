// Static file server for the demo folder with HTTP range support, so <video> can seek frame by frame while rendering.
// Usage: node serve.mjs [port=8767]
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
const ROOT = new URL("..", import.meta.url).pathname; const PORT = Number(process.argv[2] || 8767);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png",
  ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".mp4": "video/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg" };
createServer((req, res) => {
  const path = normalize(join(ROOT, decodeURIComponent(req.url.split("?")[0])));
  if (!path.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  let st; try { st = statSync(path); if (st.isDirectory()) throw 0; } catch { res.writeHead(404).end(); return; }
  const type = TYPES[extname(path)] || "application/octet-stream"; const range = req.headers.range;
  if (range) {
    const [a, b] = range.replace("bytes=", "").split("-"); const start = Number(a), end = b ? Number(b) : st.size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Cache-Control": "no-store" });
    createReadStream(path, { start, end }).pipe(res);
  } else { res.writeHead(200, { "Content-Type": type, "Content-Length": st.size, "Accept-Ranges": "bytes", "Cache-Control": "no-store" }); createReadStream(path).pipe(res); }
}).listen(PORT, "127.0.0.1", () => console.log(`serving ${ROOT} on http://127.0.0.1:${PORT}`));
