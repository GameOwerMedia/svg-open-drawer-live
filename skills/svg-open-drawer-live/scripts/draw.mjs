#!/usr/bin/env node
// Stream one SVG drawing from a chat model on OpenRouter and log every piece of it with its time.
//   node draw.mjs --model <id> --prompt "<subject>" [--tag name] [--out dir] [--max-tokens N]
//                 [--temperature T] [--system-file path] [--timeout-s N] [--no-reasoning-ladder]
//                 [--format svg|jsc] [--image <file.jpg|png|webp>]
// --format jsc asks for JSC (JSON splats and canvas ops, see assets/jsc-core.js) instead of SVG.
// --image sends a reference image (vision models only) and asks for a faithful, compact reconstruction of it
//         ("image compression mode"); --prompt is then optional and is added as a note.
// Environment: OPENROUTER_API_KEY (required), OPENROUTER_BASE_URL (default https://openrouter.ai/api/v1),
//              SVG_OPEN_DRAWER_COST_LOG (optional file; one line is appended per run).
// Writes <out>/<tag>.log.jsonl  events {t: seconds, c: content chunk} or {t, r: reasoning chars}, appended as they arrive
//        <out>/<tag>.svg        the extracted document (only when a complete one arrived; format svg)
//        <out>/<tag>.jsc.json   the validated, normalised JSC document (format jsc)
//        <out>/<tag>.meta.json  model, timings, sizes, usage and cost (also written after a timeout or a broken stream)
// <tag> may contain letters, digits, "_", "-" and "." only (it becomes a file name inside <out>).
// The key is read from the environment, sent only as an Authorization header and never printed or written.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(import.meta.url);
const { extractSvg } = req(path.join(here, "..", "assets", "svg-core.js"));
const JscCore = req(path.join(here, "..", "assets", "jsc-core.js"));
import { imageInfo, canvasFor } from "./image-info.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const flag = (k) => argv.includes("--" + k);

const model = opt("model");
const prompt = opt("prompt");
const format = opt("format", "svg");
const imagePath = opt("image");
if (!model || (!prompt && !imagePath) || !["svg", "jsc"].includes(format)) { console.error("usage: draw.mjs --model <id> (--prompt <subject> | --image <file>) [--format svg|jsc] [--tag t] [--out dir] [--timeout-s N]"); process.exit(2); }
let image = null;
if (imagePath) {
  let buf;
  try { buf = fs.readFileSync(imagePath); } catch { console.error("--image: cannot read the file"); process.exit(2); }
  const info = imageInfo(buf);
  if (!info || buf.length > 20 * 1024 * 1024) { console.error("--image must be a JPEG, PNG or WebP file of at most 20 MB"); process.exit(2); }
  image = { file: path.basename(imagePath), bytes: buf.length, ...info, canvas: canvasFor(info.w, info.h), data: buf.toString("base64") };
}
const tag = opt("tag", model.replace(/[^\w]+/g, "_"));
if (!/^[\w][\w.-]*$/.test(tag) || tag !== path.basename(tag)) { console.error("--tag may contain only letters, digits, _, - and . and must not start with a dot or dash"); process.exit(2); }
const out = opt("out", "svg-open-drawer-runs");
const maxTokens = Number(opt("max-tokens", 32000));
const temperature = Number(opt("temperature", 0.7));
const timeoutS = Number(opt("timeout-s", 900));
if (!(timeoutS > 0)) { console.error("--timeout-s must be a positive number of seconds"); process.exit(2); }
const defaultSystem = image ? (format === "jsc" ? "image-jsc.txt" : "image-svg.txt") : format === "jsc" ? "jsc.txt" : "realism.txt";
const systemFile = opt("system-file", path.join(here, "..", "references", defaultSystem));
const base = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
const key = process.env.OPENROUTER_API_KEY;
if (!key) { console.error("OPENROUTER_API_KEY is not set"); process.exit(2); }
const redact = (s) => String(s).split(key).join("***");

fs.mkdirSync(out, { recursive: true });
const system = fs.readFileSync(systemFile, "utf8").trim();
const body = {
  model, stream: true, max_tokens: maxTokens, temperature, usage: { include: true },
  messages: [{ role: "system", content: system }, { role: "user", content: userContent() }],
};

function userContent() {
  if (!image) return `Draw: ${prompt}`;
  const c = image.canvas;
  const how = format === "jsc" ? `a JSC document with "w":${c.w},"h":${c.h}` : `an SVG with viewBox="0 0 ${c.w} ${c.h}"`;
  const text = `Reference image: ${image.w}x${image.h} pixels. Reconstruct it as ${how}.` + (prompt ? ` Note: ${prompt}` : "");
  return [{ type: "text", text }, { type: "image_url", image_url: { url: `data:${image.mime};base64,${image.data}` } }];
}

// One deadline covers the whole run: connection, ladder retries and the stream.
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), timeoutS * 1000);

// Some models refuse to run without reasoning. Try without it, then with low effort, then the provider default.
const ladder = flag("no-reasoning-ladder") ? [{}] : [{ reasoning: { enabled: false } }, { reasoning: { effort: "low" } }, {}];
let res, used;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitMs = Number(process.env.SVG_OPEN_DRAWER_RETRY_MS || 20000);
async function post(extra) {
  try {
    return await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ ...body, ...extra }),
      signal: controller.signal,
    });
  } catch (e) {
    console.error(`[${tag}] request failed: ${controller.signal.aborted ? `timeout after ${timeoutS} s` : redact(e.cause?.code || e.message)}`);
    process.exit(1);
  }
}
for (const extra of ladder) {
  // 402 (credit reserve) and 429 (rate limit) say nothing about reasoning: wait and retry the SAME request.
  // Advancing the ladder on them would silently switch a model into paid reasoning mode.
  for (let attempt = 0; attempt < 6; attempt++) {
    res = await post(extra);
    if (res.ok || (res.status !== 402 && res.status !== 429) || attempt === 5) break;
    const txt = await res.text();
    console.error(`[${tag}] HTTP ${res.status}, waiting ${Math.round((waitMs * (attempt + 1)) / 1000)}s: ${redact(txt.slice(0, 100))}`);
    await sleep(waitMs * (attempt + 1));
  }
  used = extra;
  if (res.ok) break;
  const txt = await res.text();
  console.error(`[${tag}] HTTP ${res.status} with ${JSON.stringify(extra)}: ${redact(txt.slice(0, 160))}`);
  if (res.status === 402 || res.status === 429) break; // still refused after waiting: do not escalate
}
if (!res.ok) { console.error(`[${tag}] FAILED`); process.exit(1); }

const t0 = Date.now();
const now = () => +((Date.now() - t0) / 1000).toFixed(3);
const logFd = fs.openSync(path.join(out, `${tag}.log.jsonl`), "w");
let logged = 0;
const logEvent = (e) => { fs.writeSync(logFd, (logged++ ? "\n" : "") + JSON.stringify(e)); };
let content = "", reasoningChars = 0, tFirst = null, tSvg = null, usage = null, buf = "", failure = null;
const dec = new TextDecoder();

function handleLine(line) {
  line = line.trim();
  if (!line.startsWith("data:")) return;
  const d = line.slice(5).trim();
  if (d === "[DONE]") return;
  let j; try { j = JSON.parse(d); } catch { return; }
  if (j.usage) usage = j.usage;
  const delta = j.choices?.[0]?.delta;
  if (!delta) return;
  const r = delta.reasoning || delta.reasoning_content;
  if (r) { reasoningChars += r.length; logEvent({ t: now(), r: r.length }); }
  if (delta.content) {
    if (tFirst === null) tFirst = now();
    content += delta.content;
    logEvent({ t: now(), c: delta.content });
    if (tSvg === null && content.includes("<svg")) tSvg = now();
  }
}
try {
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) { handleLine(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
  }
  if (buf.trim()) handleLine(buf);
} catch (e) {
  failure = controller.signal.aborted ? `timeout after ${timeoutS} s` : redact(e.message);
}
clearTimeout(timer);
fs.closeSync(logFd);

const total = now();
let svg = null, jsc = null;
if (format === "jsc") {
  const v = JscCore.validate(JscCore.extract(content));
  if (v.ok && v.doc.ops.length) { jsc = { ops: v.doc.ops.length, warnings: v.warnings }; fs.writeFileSync(path.join(out, `${tag}.jsc.json`), JscCore.stringify(v.doc)); }
  else jsc = { ops: 0, errors: v.errors };
} else {
  svg = extractSvg(content);
  if (svg) fs.writeFileSync(path.join(out, `${tag}.svg`), svg);
}
const meta = {
  tag, model, prompt: prompt ?? null, format, ...(image ? { image: { file: image.file, bytes: image.bytes, mime: image.mime, w: image.w, h: image.h, canvas: image.canvas } } : {}),
  reasoning_mode: used, total_s: total, first_content_s: tFirst, first_svg_s: tSvg,
  content_chars: content.length, reasoning_chars: reasoningChars, complete_svg: !!svg, complete: format === "jsc" ? !!jsc?.ops : !!svg, ...(jsc ? { jsc } : {}), usage, cost_usd: usage?.cost ?? null,
  ...(failure ? { error: failure } : {}),
};
fs.writeFileSync(path.join(out, `${tag}.meta.json`), JSON.stringify(meta, null, 1));
if (process.env.SVG_OPEN_DRAWER_COST_LOG) {
  fs.appendFileSync(process.env.SVG_OPEN_DRAWER_COST_LOG, `${new Date().toISOString().slice(0, 10)} openrouter ${model} ${tag} cost ${meta.cost_usd ?? "?"} USD\n`);
}
console.log(`[${tag}] ${total}s, first content ${tFirst}s, ${content.length} chars, reasoning ${reasoningChars} chars, ${format} ${(format === "jsc" ? jsc?.ops : svg) ? "ok" : "MISSING"}, cost ${meta.cost_usd}${failure ? ", ERROR " + failure : ""}`);
if (failure) process.exit(1);
