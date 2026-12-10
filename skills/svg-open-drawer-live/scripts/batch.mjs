#!/usr/bin/env node
// Run the same subject on several models in parallel and print one comparison table.
//   node batch.mjs --models "openai/gpt-x,claude=anthropic/claude-y" --prompt "<subject>" [--out dir]
//                  [--max-tokens N] [--temperature T] [--system-file path] [--timeout-s N]
//                  [--format svg|jsc] [--image <file>]   (passed to draw.mjs; with --image, --prompt is optional)
// Tags may contain letters, digits, "_", "-" and "." only; a bad tag makes the whole batch refuse to start (exit 2).
// A model entry may be written tag=model-id to choose the output name (default: the id with non-word characters replaced).
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const models = String(opt("models", "")).split(",").map((s) => s.trim()).filter(Boolean);
const prompt = opt("prompt");
const out = opt("out", "svg-open-drawer-runs");
if (!models.length || (!prompt && !opt("image"))) { console.error('usage: batch.mjs --models "a,tag=b" (--prompt "<subject>" | --image <file>) [--format svg|jsc] [--out dir]'); process.exit(2); }
const pass = ["max-tokens", "temperature", "system-file", "timeout-s", "format", "image"].flatMap((k) => (opt(k) !== undefined ? ["--" + k, opt(k)] : []));

const tagOf = (m) => { const eq = m.indexOf("="); return eq > 0 ? m.slice(0, eq) : m.replace(/[^\w]+/g, "_"); };
const badTag = models.map(tagOf).find((t) => !/^[\w][\w.-]*$/.test(t));
if (badTag !== undefined) { console.error(`invalid tag "${badTag}": use letters, digits, _, - and . only`); process.exit(2); }

const jobs = models.map((m) => {
  const eq = m.indexOf("=");
  const id = eq > 0 ? m.slice(eq + 1) : m;
  const tag = eq > 0 ? m.slice(0, eq) : id.replace(/[^\w]+/g, "_");
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(here, "draw.mjs"), "--model", id, ...(prompt ? ["--prompt", prompt] : []), "--tag", tag, "--out", out, ...pass], { stdio: ["ignore", "pipe", "pipe"] });
    let log = ""; p.stdout.on("data", (d) => (log += d)); p.stderr.on("data", (d) => (log += d));
    p.on("close", (code) => resolve({ id, tag, code, log: log.trim() }));
  });
});

const results = await Promise.all(jobs);
const rows = results.map((r) => {
  const f = path.join(out, `${r.tag}.meta.json`);
  const m = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  return { tag: r.tag, model: r.id, ok: !!m, complete: !!(m?.complete ?? m?.complete_svg), seconds: m?.total_s ?? null, chars: m?.content_chars ?? null, cost_usd: m?.cost_usd ?? null, error: m ? null : r.log.split("\n").slice(-1)[0] };
});
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(rows, null, 1));
console.log("tag".padEnd(18), "complete".padEnd(9), "seconds".padEnd(8), "chars".padEnd(7), "cost_usd");
for (const r of rows) console.log(r.tag.padEnd(18), String(r.complete).padEnd(9), String(r.seconds ?? "-").padEnd(8), String(r.chars ?? "-").padEnd(7), r.cost_usd ?? "-", r.error ? ` ${r.error}` : "");
console.log("total cost_usd:", rows.reduce((s, r) => s + (Number(r.cost_usd) || 0), 0).toFixed(4));
process.exit(rows.some((r) => !r.ok) ? 1 : 0);
