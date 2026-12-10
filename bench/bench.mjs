#!/usr/bin/env node
// Re-runnable benchmark for image compression mode: a model redraws a source image as SVG or JSC, and every output
// is measured for size, quality, generation cost and render time, with labelled estimates of compute and energy.
//
//   node bench/bench.mjs <image> [<image> ...] [options]        (or: npm run bench -- <image> ...)
//   node bench/bench.mjs --prompt "a red rose" [options]          (no source image: size, cost and render time only)
// Options:
//   --formats svg,jsc        output formats (default both)
//   --model <id>             OpenRouter model with image input (default x-ai/grok-4.7)
//   --run <name>             results folder name under bench/results (default: date and time)
//   --out <dir>              results root (default bench/results)
//   --budget-usd <n>         stop generating before the worst case of the next run would pass this total (default 2)
//   --max-tokens <n>         per generation (default 16000; reasoning tokens count too)
//   --timeout-s <n>          per generation (default 600)
//   --reuse                  keep outputs already in the run folder (re-measure without paying again)
//   --no-generate            measure only, never call the model
//   --browser firefox|chromium   headless browser for rendering (default firefox, falls back to chromium)
//   --reps <n>               render repetitions (default 15; the first, cold one is reported separately)
//   --active-params <n>      assumed active parameters for the FLOP estimate (default 1e11, see estimates.mjs)
// Needs: OPENROUTER_API_KEY for generation. Playwright (npm i -g playwright or PLAYWRIGHT_MODULE=<path>) with Firefox
// or Chromium for rendering and quality; without it, size and generation numbers are still written.
// Optional LPIPS: python with lpips and torch (bench/lpips.py; LPIPS_PYTHON picks the interpreter).
// Writes <out>/<run>/results.json, results.md, sbs/*.png (source | reconstruction) and gen/ (logs, outputs, meta).
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { imageInfo } from "../skills/svg-open-drawer-live/scripts/image-info.mjs";
import { ASSUMPTIONS, generationFlops, joulesForFlops, lteDownloadJoules, lteFixedJoules, phoneRenderJoules, toWh } from "./estimates.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const argv = process.argv.slice(2);
const VALUED = new Set(["formats", "model", "run", "out", "budget-usd", "max-tokens", "timeout-s", "browser", "reps", "active-params", "prompt"]);
const opts = {}, inputs = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); if (VALUED.has(k)) opts[k] = argv[++i]; else opts[k] = true; }
  else inputs.push(a);
}
if (opts.help || (!inputs.length && !opts.prompt)) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 23).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(opts.help ? 0 : 2);
}
const formats = String(opts.formats || "svg,jsc").split(",").map((s) => s.trim()).filter((f) => f === "svg" || f === "jsc");
const model = opts.model || "x-ai/grok-4.7";
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const run = String(opts.run || stamp);
if (!/^[\w][\w.-]*$/.test(run)) { console.error("--run may contain letters, digits, _, - and . only"); process.exit(2); }
const outRoot = path.resolve(opts.out || path.join(here, "results"));
const dir = path.join(outRoot, run), gen = path.join(dir, "gen"), sbsDir = path.join(dir, "sbs");
const budget = Number(opts["budget-usd"] ?? 2), maxTokens = Number(opts["max-tokens"] ?? 16000), reps = Number(opts.reps ?? 15);
const activeParams = Number(opts["active-params"] ?? ASSUMPTIONS.activeParams);
fs.mkdirSync(gen, { recursive: true }); fs.mkdirSync(sbsDir, { recursive: true });

// OpenRouter prices for the worst-case budget check (USD per token); actual cost comes from the usage field.
const PRICE = { "x-ai/grok-4.7": { in: 2e-6, out: 6e-6 } };
const price = PRICE[model] || { in: 1e-5, out: 3e-5 };

const slug = (s) => s.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_").replace(/^[^\w]+/, "") || "input";
const cases = [];
if (inputs.length) {
  for (const p of inputs) {
    const abs = path.resolve(p), buf = fs.readFileSync(abs), info = imageInfo(buf);
    if (!info) { console.error("not a JPEG, PNG or WebP file: " + path.basename(p)); process.exit(2); }
    for (const f of formats) cases.push({ input: path.basename(abs), abs, bytes: buf.length, info, format: f, tag: slug(path.basename(abs)) + "_" + f });
  }
} else for (const f of formats) cases.push({ input: null, prompt: opts.prompt, format: f, tag: "prompt_" + f });

const readMeta = (tag) => { try { return JSON.parse(fs.readFileSync(path.join(gen, tag + ".meta.json"), "utf8")); } catch { return null; } };
const outFile = (c) => path.join(gen, c.tag + (c.format === "jsc" ? ".jsc.json" : ".svg"));

// ---------- 1. generate ----------
let spent = 0;
for (const c of cases) {
  const prev = readMeta(c.tag);
  if (prev && (opts.reuse || opts["no-generate"]) && fs.existsSync(outFile(c))) { c.meta = prev; spent += Number(prev.cost_usd) || 0; c.reused = true; continue; }
  if (opts["no-generate"]) { c.skipped = "no output and --no-generate"; continue; }
  const worst = spent + maxTokens * price.out + (c.bytes ? 4000 : 500) * price.in;
  if (worst > budget) { c.skipped = "budget: the worst case of this run would pass " + budget + " USD"; console.error("[" + c.tag + "] skipped, " + c.skipped); continue; }
  const args = [path.join(repo, "skills", "svg-open-drawer-live", "scripts", "draw.mjs"), "--model", model, "--format", c.format, "--tag", c.tag, "--out", gen,
    "--max-tokens", String(maxTokens), "--timeout-s", String(opts["timeout-s"] || 600), ...(c.abs ? ["--image", c.abs] : ["--prompt", c.prompt])];
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  c.wallMs = Date.now() - t0;
  process.stdout.write((r.stdout || "") + (r.stderr || ""));
  c.meta = readMeta(c.tag);
  spent += Number(c.meta?.cost_usd) || 0;
}

// JSC outputs are rebuilt from the recorded stream with the current validator, so every run is measured the same way.
const JscCore = createRequire(import.meta.url)(path.join(repo, "skills", "svg-open-drawer-live", "assets", "jsc-core.js"));
for (const c of cases) {
  if (c.format !== "jsc" || !c.meta) continue;
  try {
    const text = fs.readFileSync(path.join(gen, c.tag + ".log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).c || "").join("");
    const v = JscCore.validate(JscCore.extract(text));
    if (v.ok && v.doc.ops.length) fs.writeFileSync(outFile(c), JscCore.stringify(v.doc));
  } catch { /* keep what draw.mjs wrote */ }
}

// ---------- 2. render and measure (headless browser) ----------
function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_MODULE, "playwright"].filter(Boolean);
  for (const t of tries) { try { return createRequire(path.join(process.cwd(), "x.js"))(t); } catch { /* next */ } }
  return null;
}
function serve() {
  const roots = { "/": repo };
  const inputsByName = new Map(cases.filter((c) => c.abs).map((c) => [c.input, c.abs]));
  const types = { ".html": "text/html", ".js": "text/javascript", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
  const srv = http.createServer((q, s) => {
    let u; try { u = decodeURIComponent(new URL(q.url, "http://x").pathname); } catch { s.writeHead(400); return s.end(); }
    let file = null;
    if (u.startsWith("/__input/")) file = inputsByName.get(u.slice(9)) || null;
    else if (u.startsWith("/__out/")) { const f = path.resolve(dir, u.slice(7)); if (f.startsWith(dir + path.sep)) file = f; }
    else { const f = path.resolve(roots["/"], "." + u); if (f.startsWith(repo + path.sep)) file = f; }
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { "content-type": types[path.extname(file).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(file).pipe(s);
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}
const pw = loadPlaywright();
let browserInfo = null;
const measured = cases.filter((c) => c.meta && fs.existsSync(outFile(c)));
if (pw && measured.length) {
  const srv = await serve(), base = "http://127.0.0.1:" + srv.address().port;
  let browser = null;
  for (const name of [opts.browser || "firefox", "chromium"]) {
    try { browser = await pw[name].launch(); browserInfo = { name, version: browser.version(), fallback: name !== (opts.browser || "firefox") }; break; } catch (e) { console.error("browser " + name + " not available: " + String(e.message).split("\n")[0]); }
  }
  if (browser) {
    const page = await browser.newPage();
    await page.goto(base + "/bench/render.html");
    await page.waitForFunction(() => window.ready === true);
    for (const c of measured) {
      const outBytes = fs.statSync(outFile(c)).size;
      const labels = [c.input ? "source " + (c.bytes / 1024).toFixed(1) + " KB " + c.info.mime.split("/")[1] : "", c.format.toUpperCase() + " " + (outBytes / 1024).toFixed(1) + " KB (" + model + ")"];
      try {
        const r = await page.evaluate((a) => window.bench(a), { src: c.input ? "/__input/" + encodeURIComponent(c.input) : null, out: "/__out/gen/" + path.basename(outFile(c)), kind: c.format, reps, labels });
        c.render = { w: r.w, h: r.h, renderMs: r.renderMs, features: r.feat, psnr: r.psnr ?? null, ssim: r.ssim ?? null };
        const png = (d) => Buffer.from(d.split(",")[1], "base64");
        fs.writeFileSync(path.join(sbsDir, c.tag + ".rec.png"), png(r.recPng));
        if (r.srcPng) { fs.writeFileSync(path.join(sbsDir, slug(c.input) + ".src.png"), png(r.srcPng)); fs.writeFileSync(path.join(sbsDir, c.tag + ".png"), png(r.sbsPng)); }
      } catch (e) { c.render = { error: String(e.message).split("\n")[0].replace(/blob:\S+|https?:\/\/127\.0\.0\.1:\d+\S*/g, "<local URL>") }; }
    }
    await browser.close();
  }
  srv.close();
}

// ---------- 3. LPIPS (optional) ----------
const py = process.env.LPIPS_PYTHON || (process.platform === "win32" ? "python" : "python3");
let lpipsNote = null;
for (const c of measured) {
  if (!c.input || !c.render || c.render.error) continue;
  if (lpipsNote) { c.lpips = null; continue; }
  const r = spawnSync(py, [path.join(here, "lpips.py"), path.join(sbsDir, slug(c.input) + ".src.png"), path.join(sbsDir, c.tag + ".rec.png")], { encoding: "utf8" });
  let j = null; try { j = JSON.parse((r.stdout || "").trim().split("\n").pop()); } catch { j = null; }
  if (j && typeof j.lpips === "number") c.lpips = j.lpips;
  else { c.lpips = null; lpipsNote = j?.error || "python not found"; }
}

// ---------- 4. table ----------
const rows = cases.map((c) => {
  const m = c.meta || {}, u = m.usage || {}, has = c.meta && fs.existsSync(outFile(c));
  const outBytes = has ? fs.statSync(outFile(c)).size : null;
  const gz = has ? zlib.gzipSync(fs.readFileSync(outFile(c)), { level: 9 }).length : null;
  const px = c.info ? c.info.w * c.info.h : c.render?.w ? c.render.w * c.render.h : null;
  const tin = u.prompt_tokens ?? null, tout = u.completion_tokens ?? null;
  const flops = tin != null && tout != null ? generationFlops(tin, tout, activeParams) : null;
  const renderMs = c.render?.renderMs?.mean ?? null; // mean of the warm renders (browsers coarsen timers, so one render is too short to time alone)
  const row = {
    input: c.input, prompt: c.prompt ?? null, format: c.format, model, tag: c.tag,
    source: c.input ? { bytes: c.bytes, mime: c.info.mime, w: c.info.w, h: c.info.h, bpp: +((c.bytes * 8) / px).toFixed(4) } : null,
    output: has ? { bytes: outBytes, gzip_bytes: gz, bpp: px ? +((outBytes * 8) / px).toFixed(4) : null, gzip_bpp: px ? +((gz * 8) / px).toFixed(4) : null, ops: m.jsc?.ops ?? null } : null,
    savings: has && c.input ? { bits: (c.bytes - outBytes) * 8, fraction: +(1 - outBytes / c.bytes).toFixed(4), gzip_bits: (c.bytes - gz) * 8, gzip_fraction: +(1 - gz / c.bytes).toFixed(4) } : null,
    quality: c.render && !c.render.error && c.input ? { ssim: c.render.ssim, psnr_db: c.render.psnr, lpips: c.lpips ?? null } : null,
    generation: c.meta ? { duration_ms: Math.round((m.total_s || 0) * 1000), tokens_in: tin, tokens_out: tout, reasoning_tokens: u.completion_tokens_details?.reasoning_tokens ?? null, cost_usd: m.cost_usd ?? null, complete: !!(m.complete ?? m.complete_svg), reused: !!c.reused } : null,
    estimates: flops != null ? {
      label: "ESTIMATE (assumptions in bench/estimates.mjs)",
      flops, h100_joules: +joulesForFlops(flops, ASSUMPTIONS.h100).toFixed(1), h100_wh: +toWh(joulesForFlops(flops, ASSUMPTIONS.h100)).toFixed(4),
      cpu_joules: +joulesForFlops(flops, ASSUMPTIONS.cpu).toFixed(0), cpu_wh: +toWh(joulesForFlops(flops, ASSUMPTIONS.cpu)).toFixed(2),
    } : null,
    render: c.render && !c.render.error ? { ms_mean: renderMs, ms_median: c.render.renderMs.median, ms_first: c.render.renderMs.first, runs: c.render.renderMs.runs, browser: browserInfo, canvas_features: c.render.features } : c.render?.error ? { error: c.render.error } : null,
    phone_estimate: has && c.input && renderMs != null ? {
      label: "ESTIMATE (LTE model of Huang et al. 2012; render time x slowdown x phone CPU power)",
      lte_download_original_mj: +(lteDownloadJoules(c.bytes) * 1000).toFixed(2),
      lte_download_vector_mj: +(lteDownloadJoules(gz) * 1000).toFixed(2),
      phone_render_vector_mj: +(phoneRenderJoules(renderMs) * 1000).toFixed(2),
      vector_total_mj: +((lteDownloadJoules(gz) + phoneRenderJoules(renderMs)) * 1000).toFixed(2),
      lte_fixed_overhead_mj_each: +(lteFixedJoules() * 1000).toFixed(0),
    } : null,
    skipped: c.skipped || null,
  };
  return row;
});
const total = { cost_usd: +rows.reduce((s, r) => s + (Number(r.generation?.cost_usd) || 0), 0).toFixed(6), tokens_in: rows.reduce((s, r) => s + (r.generation?.tokens_in || 0), 0), tokens_out: rows.reduce((s, r) => s + (r.generation?.tokens_out || 0), 0) };
const result = { run, created: new Date().toISOString(), model, formats, budget_usd: budget, assumptions: { ...ASSUMPTIONS, activeParams }, browser: browserInfo, lpips: lpipsNote ? "skipped: " + lpipsNote : "measured", node: process.version, total, rows };
fs.writeFileSync(path.join(dir, "results.json"), JSON.stringify(result, null, 1));

const f = (v, d = 0) => (v == null ? "-" : typeof v === "number" ? v.toFixed(d) : String(v));
const sci = (v) => (v == null ? "-" : v.toExponential(1));
const md = [];
md.push("# Benchmark " + run, "", "Model " + model + ". Rendering: " + (browserInfo ? browserInfo.name + " " + browserInfo.version + (browserInfo.fallback ? " (fallback)" : "") : "not measured (no Playwright)") + ". LPIPS: " + result.lpips + ".", "");
md.push("| input | format | source | output (gzip) | bpp | saved | SSIM | PSNR dB | LPIPS | gen s | tokens in/out | cost USD | render ms | FLOPs (est.) | H100 Wh (est.) | CPU Wh (est.) | phone mJ original / vector (est.) |");
md.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  if (r.skipped) { md.push("| " + (r.input || "prompt") + " | " + r.format + " | skipped: " + r.skipped + " |||||||||||||||"); continue; }
  md.push("| " + [r.input || "prompt", r.format, r.source ? (r.source.bytes / 1024).toFixed(1) + " KB " + r.source.mime.split("/")[1] + " " + r.source.w + "x" + r.source.h : "-",
    r.output ? r.output.bytes + " B (" + r.output.gzip_bytes + " B)" : "-", r.output ? f(r.output.gzip_bpp, 3) : "-", r.savings ? (r.savings.gzip_fraction * 100).toFixed(1) + " %" : "-",
    r.render?.error ? "render failed" : f(r.quality?.ssim, 3), f(r.quality?.psnr_db, 1), f(r.quality?.lpips, 3), r.generation ? (r.generation.duration_ms / 1000).toFixed(0) : "-",
    r.generation ? r.generation.tokens_in + " / " + r.generation.tokens_out : "-", f(r.generation?.cost_usd, 4), f(r.render?.ms_mean, 1), sci(r.estimates?.flops), f(r.estimates?.h100_wh, 3), f(r.estimates?.cpu_wh, 1),
    r.phone_estimate ? r.phone_estimate.lte_download_original_mj.toFixed(0) + " / " + r.phone_estimate.vector_total_mj.toFixed(0) : "-"].join(" | ") + " |");
}
md.push("", "Total: " + total.cost_usd + " USD, " + total.tokens_in + " prompt tokens, " + total.tokens_out + " completion tokens.", "");
for (const r of rows) if (r.render?.error) md.push("Render failed for " + r.tag + ": " + r.render.error + " (the output is kept in gen/ as written by the model).");
md.push("", "Render ms is the mean of the warm renders in the headless browser named above (decode and draw at the source size). bpp and saved use the gzip size of the output (what a server would send) against the source file as stored. SSIM is luma SSIM (11x11 Gaussian, sigma 1.5); PSNR over RGB; LPIPS (AlexNet) only when python, lpips and torch are installed; lower LPIPS is better.");
md.push("FLOPs, Wh and phone mJ are ESTIMATES from the assumptions in bench/estimates.mjs (" + sci(activeParams) + " active parameters is a placeholder; H100 " + ASSUMPTIONS.h100.watts + " W at " + ASSUMPTIONS.h100.utilisation * 100 + " % utilisation; CPU " + ASSUMPTIONS.cpu.name + " " + ASSUMPTIONS.cpu.watts + " W; LTE " + ASSUMPTIONS.lte.throughputMbps + " Mbps, tail excluded: about " + (lteFixedJoules() * 1000).toFixed(0) + " mJ extra per download either way). Phone vector = LTE download of the gzip output + render time x " + ASSUMPTIONS.phone.renderSlowdown + " x " + ASSUMPTIONS.phone.cpuWatts + " W.");
fs.writeFileSync(path.join(dir, "results.md"), md.join("\n") + "\n");
console.log(md.join("\n"));
console.log("\nwritten: " + path.relative(process.cwd(), dir));
