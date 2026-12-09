import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const skill = path.join(root, "skills", "svg-open-drawer-live");
export const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="#123"/><circle cx="512" cy="512" r="200" fill="#c22"/></svg>';

export function tmpdir(prefix = "svg-open-drawer-test-") { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }
export function rmrf(...dirs) { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }

/** Run fn(dir) with a fresh temporary directory that is removed afterwards, also when fn throws. */
export async function withTmp(fn) {
  const dir = tmpdir();
  try { return await fn(dir); } finally { rmrf(dir); }
}

/** Stop a test server even when a response is still open (mock streams that never finish). */
export function closeServer(server) {
  return new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.(); });
}

/**
 * Mock of an OpenAI-compatible streaming endpoint. plan(reqBody, n) returns {status, error} or {chunks, usage, hang}.
 * With hang: true the stream stays open after the last chunk, like a stalled provider.
 */
export function mockApi(plan) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      const p = plan(body, seen.length);
      if (p.status && p.status !== 200) { res.writeHead(p.status, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { message: p.error || "error" } })); }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      (async () => {
        for (const c of p.chunks) { send({ choices: [{ delta: c.reasoning ? { reasoning: c.reasoning } : { content: c.content } }] }); await new Promise((r) => setTimeout(r, 5)); }
        if (p.hang) return;
        if (p.usage) send({ choices: [], usage: p.usage });
        res.write("data: [DONE]\n\n"); res.end();
      })();
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}/api/v1` })));
}

export function run(script, args, env = {}, cwd) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [script, ...args], { env: { ...process.env, ...env }, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d) => (stdout += d)); p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

export function split(text, n = 4) { const out = []; const k = Math.ceil(text.length / n); for (let i = 0; i < text.length; i += k) out.push({ content: text.slice(i, i + k) }); return out; }
