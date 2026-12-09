import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { skill, SVG, withTmp, mockApi, closeServer, run, split } from "./helpers.mjs";

function get(url) {
  return new Promise((resolve, reject) => http.get(url, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve({ status: res.statusCode, type: res.headers["content-type"], body: b })); }).on("error", reject));
}
async function withServer(runs, fn) {
  const p = spawn(process.execPath, [path.join(skill, "scripts", "serve.mjs"), "--runs", runs, "--port", "0"], { stdio: ["ignore", "pipe", "pipe"] });
  const url = await new Promise((resolve, reject) => {
    let buf = ""; const t = setTimeout(() => reject(new Error("server did not start: " + buf)), 10000);
    p.stdout.on("data", (d) => { buf += d; const m = buf.match(/http:\/\/localhost:(\d+)\//); if (m) { clearTimeout(t); resolve(`http://127.0.0.1:${m[1]}`); } });
  });
  try { await fn(url); } finally { p.kill(); }
}

test("serve.mjs serves pages and runs, and refuses path traversal", () => withTmp(async (base) => {
  const runs = path.join(base, "runs");
  fs.mkdirSync(runs);
  fs.writeFileSync(path.join(runs, "a.meta.json"), '{"ok":1}');
  fs.writeFileSync(path.join(base, "secret-outside.txt"), "nope"); // sits next to the runs folder
  await withServer(runs, async (u) => {
    const idx = await get(u + "/"); assert.equal(idx.status, 200); assert.match(idx.type, /text\/html/); assert.match(idx.body, /SVG Open Drawer Live player/);
    assert.equal((await get(u + "/grid.html")).status, 200);
    assert.match((await get(u + "/svg-core.js")).body, /closeSvg/);
    const m = await get(u + "/runs/a.meta.json"); assert.equal(m.status, 200); assert.equal(m.body, '{"ok":1}');
    for (const bad of ["/runs/../secret-outside.txt", "/runs/..%2Fsecret-outside.txt", "/..%2F..%2Fpackage.json", "/%2e%2e/%2e%2e/README.md", "/runs/missing.json"]) {
      const r = await get(u + bad); assert.ok([400, 404].includes(r.status), `${bad} -> ${r.status}`); assert.ok(!r.body.includes("nope"));
    }
  });
}));

test("batch.mjs runs several models in parallel, honours tag=model and prints a table with the total", () => withTmp(async (out) => {
  const api = await mockApi((body) => body.model === "vendor/bad" ? { status: 500, error: "boom" } : { chunks: split(SVG, 3), usage: { cost: body.model === "vendor/a" ? 0.01 : 0.02 } });
  try {
    const r = await run(path.join(skill, "scripts", "batch.mjs"), ["--models", "vendor/a,second=vendor/b,vendor/bad", "--prompt", "circle", "--out", out], { OPENROUTER_API_KEY: "k", OPENROUTER_BASE_URL: api.base });
    assert.equal(r.code, 1, "one model failed so the exit code is 1");
    assert.match(r.stdout, /vendor_a\s+true/); assert.match(r.stdout, /second\s+true/); assert.match(r.stdout, /vendor_bad\s+false/);
    assert.match(r.stdout, /total cost_usd: 0\.0300/);
    const rows = JSON.parse(fs.readFileSync(path.join(out, "summary.json"), "utf8"));
    assert.equal(rows.length, 3); assert.equal(rows.find((x) => x.tag === "second").model, "vendor/b");
    assert.ok(fs.existsSync(path.join(out, "second.svg")));
  } finally { await closeServer(api.server); }
}));

test("batch.mjs refuses to start when a tag could leave the output directory", () => withTmp(async (base) => {
  const out = path.join(base, "runs");
  const r = await run(path.join(skill, "scripts", "batch.mjs"), ["--models", "ok=vendor/a,../escape=vendor/b", "--prompt", "circle", "--out", out], { OPENROUTER_API_KEY: "k", OPENROUTER_BASE_URL: "http://127.0.0.1:1/api/v1" });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /invalid tag/);
  assert.equal(fs.existsSync(out), false);
}));
