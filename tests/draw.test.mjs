import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { skill, SVG, withTmp, mockApi, closeServer, run, split } from "./helpers.mjs";

const draw = path.join(skill, "scripts", "draw.mjs");
const KEY = "TESTKEY-0123456789-not-a-credential";
const ENV = (api) => ({ OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: api.base });

test("draw.mjs streams a mock reply into log, svg and meta files and never leaks the key", () => withTmp(async (out) => {
  const api = await mockApi(() => ({ chunks: split("Sure!\n```svg\n" + SVG + "\n```", 6), usage: { prompt_tokens: 10, completion_tokens: 20, cost: 0.0123 } }));
  const costLog = path.join(out, "costs.log");
  try {
    const r = await run(draw, ["--model", "vendor/some-model", "--prompt", "a red circle", "--tag", "t1", "--out", out],
      { ...ENV(api), SVG_OPEN_DRAWER_COST_LOG: costLog });
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.equal(fs.readFileSync(path.join(out, "t1.svg"), "utf8"), SVG);
    const meta = JSON.parse(fs.readFileSync(path.join(out, "t1.meta.json"), "utf8"));
    assert.equal(meta.complete_svg, true);
    assert.equal(meta.cost_usd, 0.0123);
    assert.equal(meta.model, "vendor/some-model");
    assert.equal(meta.error, undefined);
    const events = fs.readFileSync(path.join(out, "t1.log.jsonl"), "utf8").split("\n").map((l) => JSON.parse(l));
    assert.ok(events.length >= 6);
    assert.ok(events.every((e, i) => i === 0 || e.t >= events[i - 1].t), "timestamps are monotonic");
    assert.equal(events.map((e) => e.c || "").join(""), "Sure!\n```svg\n" + SVG + "\n```");
    assert.match(fs.readFileSync(costLog, "utf8"), /vendor\/some-model t1 cost 0.0123 USD/);
    // request shape and key hygiene
    assert.equal(api.seen[0].url, "/api/v1/chat/completions");
    assert.equal(api.seen[0].auth, `Bearer ${KEY}`);
    assert.equal(api.seen[0].body.stream, true);
    assert.match(api.seen[0].body.messages[1].content, /a red circle/);
    for (const f of fs.readdirSync(out)) assert.ok(!fs.readFileSync(path.join(out, f), "utf8").includes(KEY), `${f} contains the key`);
    assert.ok(!(r.stdout + r.stderr).includes(KEY));
  } finally { await closeServer(api.server); }
}));

test("draw.mjs walks the reasoning ladder when a model refuses to run without reasoning", () => withTmp(async (out) => {
  const api = await mockApi((body) => body.reasoning?.enabled === false
    ? { status: 400, error: "Reasoning is mandatory for this endpoint and cannot be disabled." }
    : { chunks: [{ reasoning: "thinking..." }, ...split(SVG, 3)], usage: { cost: 0.01 } });
  try {
    const r = await run(draw, ["--model", "vendor/thinker", "--prompt", "x", "--tag", "t2", "--out", out], ENV(api));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(api.seen.length, 2);
    assert.deepEqual(api.seen[1].body.reasoning, { effort: "low" });
    const meta = JSON.parse(fs.readFileSync(path.join(out, "t2.meta.json"), "utf8"));
    assert.deepEqual(meta.reasoning_mode, { reasoning: { effort: "low" } });
    assert.ok(meta.reasoning_chars > 0);
    assert.match(r.stderr, /HTTP 400/);
  } finally { await closeServer(api.server); }
}));

test("draw.mjs marks a cut-off reply as incomplete and writes no .svg", () => withTmp(async (out) => {
  const api = await mockApi(() => ({ chunks: split(SVG.slice(0, 90), 3) }));
  try {
    const r = await run(draw, ["--model", "vendor/short", "--prompt", "x", "--tag", "t3", "--out", out], ENV(api));
    assert.equal(r.code, 0);
    assert.equal(fs.existsSync(path.join(out, "t3.svg")), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, "t3.meta.json"), "utf8")).complete_svg, false);
    assert.match(r.stdout, /svg MISSING/);
  } finally { await closeServer(api.server); }
}));

test("draw.mjs fails with exit 2 and no network call when the key is missing", () => withTmp(async (out) => {
  const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", out], { OPENROUTER_API_KEY: "" });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /OPENROUTER_API_KEY is not set/);
}));

test("draw.mjs exits 1 when every attempt is rejected and redacts every occurrence of the key in error text", () => withTmp(async (out) => {
  const api = await mockApi(() => ({ status: 401, error: `bad key ${KEY}, again ${KEY}` }));
  try {
    const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", out, "--tag", "t5"], ENV(api));
    assert.equal(r.code, 1);
    assert.match(r.stderr, /FAILED/);
    assert.ok(!r.stderr.includes(KEY), "the key is redacted everywhere");
    assert.ok(r.stderr.includes("bad key ***, again ***"), r.stderr);
    assert.equal(api.seen.length, 3, "all three ladder steps were tried");
  } finally { await closeServer(api.server); }
}));

test("draw.mjs --system-file replaces the system prompt", () => withTmp(async (dir) => {
  const api = await mockApi(() => ({ chunks: split(SVG, 2) }));
  const sys = path.join(dir, "sys.txt");
  fs.writeFileSync(sys, "CUSTOM SYSTEM PROMPT");
  try {
    const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", dir, "--tag", "t6", "--system-file", sys], ENV(api));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(api.seen[0].body.messages[0].content, "CUSTOM SYSTEM PROMPT");
  } finally { await closeServer(api.server); }
}));

test("draw.mjs refuses tags that could leave the output directory", () => withTmp(async (base) => {
  const out = path.join(base, "runs");
  for (const bad of ["../escape", "a/b", "a\\b", ".hidden", "-x", "x y", ""]) {
    const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", out, "--tag", bad], { OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: "http://127.0.0.1:9/never" });
    assert.equal(r.code, 2, `tag ${JSON.stringify(bad)} -> ${r.code} ${r.stderr}`);
    assert.match(r.stderr, /--tag/);
  }
  assert.equal(fs.existsSync(out), false, "nothing was created");
  assert.deepEqual(fs.readdirSync(base), []);
}));

test("draw.mjs rejects a non-positive --timeout-s", () => withTmp(async (out) => {
  const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", out, "--timeout-s", "0"], { OPENROUTER_API_KEY: KEY });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /--timeout-s/);
}));

test("draw.mjs stops at --timeout-s, keeps the partial log written so far and records the error", () => withTmp(async (out) => {
  const api = await mockApi(() => ({ chunks: split(SVG.slice(0, 120), 4), hang: true }));
  try {
    const t0 = Date.now();
    const r = await run(draw, ["--model", "vendor/stalled", "--prompt", "x", "--tag", "t8", "--out", out, "--timeout-s", "1.5"], ENV(api));
    assert.equal(r.code, 1, r.stderr + r.stdout);
    assert.ok(Date.now() - t0 < 20000, "did not hang");
    assert.match(r.stdout + r.stderr, /timeout after 1.5 s/);
    const events = fs.readFileSync(path.join(out, "t8.log.jsonl"), "utf8").split("\n").map((l) => JSON.parse(l));
    assert.equal(events.map((e) => e.c || "").join(""), SVG.slice(0, 120), "the chunks received before the stall are on disk");
    const meta = JSON.parse(fs.readFileSync(path.join(out, "t8.meta.json"), "utf8"));
    assert.match(meta.error, /timeout/);
    assert.equal(meta.complete_svg, false);
    assert.equal(fs.existsSync(path.join(out, "t8.svg")), false);
  } finally { await closeServer(api.server); }
}));

test("draw.mjs reports a refused connection without a stack trace and without the key", () => withTmp(async (out) => {
  const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", out, "--tag", "t9", "--no-reasoning-ladder"],
    { OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: "http://127.0.0.1:1/api/v1" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /request failed/);
  assert.ok(!r.stderr.includes(KEY));
  assert.ok(!/\n\s+at /.test(r.stderr), "no stack trace");
}));

test("draw.mjs waits and retries on 402 without escalating to reasoning mode", () => withTmp(async (out) => {
  const api = await mockApi((body, n) => n === 1 ? { status: 402, error: "would exceed your available credits" } : { chunks: split(SVG, 3), usage: { cost: 0.01 } });
  try {
    const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", out, "--tag", "t7"], { OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: api.base, SVG_OPEN_DRAWER_RETRY_MS: "50" });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(api.seen.length, 2);
    assert.deepEqual(api.seen[1].body.reasoning, { enabled: false }, "the retry kept reasoning disabled");
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, "t7.meta.json"), "utf8")).reasoning_mode, { reasoning: { enabled: false } });
  } finally { await closeServer(api.server); }
}));

test("draw.mjs gives up on a persistent 402 without trying reasoning modes", () => withTmp(async (out) => {
  const api = await mockApi(() => ({ status: 402, error: "no credits" }));
  try {
    const r = await run(draw, ["--model", "m", "--prompt", "p", "--out", out, "--tag", "t10"], { OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: api.base, SVG_OPEN_DRAWER_RETRY_MS: "5" });
    assert.equal(r.code, 1);
    assert.equal(api.seen.length, 6, "six attempts of the same request");
    assert.ok(api.seen.every((x) => x.body.reasoning?.enabled === false));
  } finally { await closeServer(api.server); }
}));
