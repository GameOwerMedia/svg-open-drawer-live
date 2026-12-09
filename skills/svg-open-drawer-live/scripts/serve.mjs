#!/usr/bin/env node
// Tiny static server for the viewer pages. Binds to 127.0.0.1 only.
//   node serve.mjs [--runs <dir>] [--port <n>]      (port 0 = pick a free one)
// "/" and every other path come from the skill's assets folder; "/runs/..." comes from the runs folder.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const assets = path.resolve(here, "..", "assets");
const runs = path.resolve(opt("runs", "svg-open-drawer-runs"));
const port = Number(opt("port", 8372));

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json",
  ".jsonl": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".mp4": "video/mp4",
};

function resolveInside(root, rel) {
  const p = path.resolve(root, "." + path.sep + rel);
  const r = path.relative(root, p);
  return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)) ? p : null;
}

const server = http.createServer((req, res) => {
  try {
    let u = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (u === "/") u = "/player.html";
    const inRuns = u.startsWith("/runs/");
    const file = inRuns ? resolveInside(runs, u.slice("/runs/".length)) : resolveInside(assets, u.slice(1));
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  } catch { res.writeHead(400); res.end("bad request"); }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`listening http://localhost:${server.address().port}/ (runs: ${runs})`);
});
