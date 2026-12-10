import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const J = createRequire(import.meta.url)(path.join(here, "..", "skills", "svg-open-drawer-live", "assets", "jsc-core.js"));

const doc = {
  jsc: 1, w: 100, h: 80, bg: "#fff",
  ops: [
    { o: "e", x: 10, y: 10, rx: 5, ry: 3, r: 30, c: "#f00", a: 0.5 },
    { o: "E", d: [[1, 2, 3, 4, 5, "#00ff00", 0.3], [1, 2, 3, 4, 5, "bad"], [7, 8, 9, 9, 0, "#0000ff80"]], k: 0.5 },
    { o: "r", x: 0, y: 0, w: 50, h: 20, g: { l: [0, 0, 50, 0], s: [[0, "#000"], [1, "#fff"]] } },
    { o: "p", d: "M0 0L10 10C1 2 3 4 5 6Z", c: "#123", s: "#456", lw: 2, m: "multiply", b: 3 },
    { o: "script", src: "x" },
  ],
};
const text = "Here you go:\n```json\n" + JSON.stringify(doc, null, 1) + "\n```\n";

test("extract finds the JSON object inside fences and prose", () => {
  assert.deepEqual(J.extract(text), doc);
  assert.equal(J.extract("no json here"), null);
  assert.equal(J.extract("{broken"), null);
});

test("validate keeps allowed ops, expands splat batches and drops the rest", () => {
  const v = J.validate(J.extract(text));
  assert.equal(v.ok, true);
  assert.deepEqual(v.doc.ops.map((o) => o.o), ["e", "e", "e", "r", "p"]);
  assert.deepEqual(v.doc.ops[0].c, [255, 0, 0, 1]);
  assert.equal(v.doc.ops[0].a, 0.5);
  assert.equal(v.doc.ops[1].k, 0.5);
  assert.equal(v.doc.ops[2].c[3], 0.5);
  assert.equal(v.doc.ops[4].m, "multiply");
  assert.equal(v.doc.ops[4].b, 3);
  assert.match(v.warnings.join(" "), /dropped/);
});

test("validate rejects wrong versions, missing sizes and non-objects", () => {
  assert.equal(J.validate({ jsc: 2, w: 10, h: 10, ops: [] }).ok, false);
  assert.equal(J.validate({ jsc: 1, w: "x", h: 10, ops: [] }).ok, false);
  assert.equal(J.validate([1, 2]).ok, false);
  assert.equal(J.validate(null).ok, false);
});

test("numbers are clamped and only hex colours, known blend modes and SVG path letters pass", () => {
  const v = J.validate({ jsc: 1, w: 1e9, h: 10, ops: [
    { o: "e", x: 1e12, y: -1e12, rx: -5, ry: 1e9, r: 7200, c: "#abc", a: 7, b: 1e6, m: "evil" },
    { o: "e", x: 1, y: 1, rx: 1, ry: 1, c: "red" },
    { o: "e", x: 1, y: 1, rx: 1, ry: 1, c: "url(javascript:alert(1))" },
    { o: "p", d: "M0 0 L 1 1 <script>", c: "#000" },
    { o: "p", d: "javascript:alert(1)", c: "#000" },
    { o: "p", d: "L0 0", c: "#000" },
    { o: "r", x: 0, y: 0, w: 10, h: 10, c: "#000", m: "difference" },
  ] });
  assert.equal(v.doc.w, J.LIMITS.maxSide);
  const e = v.doc.ops[0];
  assert.ok(Math.abs(e.x) <= 2 * J.LIMITS.maxSide && Math.abs(e.y) <= 2 * J.LIMITS.maxSide);
  assert.equal(e.rx, 0.25);
  assert.equal(e.a, 1);
  assert.equal(e.b, J.LIMITS.maxBlur);
  assert.equal(e.m, undefined);
  assert.equal(e.r, 0);
  assert.equal(v.doc.ops.length, 2);
  assert.equal(v.doc.ops[1].m, "difference");
});

test("op count and path length are capped", () => {
  const many = { jsc: 1, w: 10, h: 10, ops: [{ o: "E", d: Array.from({ length: J.LIMITS.maxOps + 50 }, () => [1, 1, 1, 1, 0, "#000"]) }] };
  const v = J.validate(many);
  assert.equal(v.doc.ops.length, J.LIMITS.maxOps);
  assert.match(v.warnings.join(" "), /limit/);
  const long = J.validate({ jsc: 1, w: 10, h: 10, ops: [{ o: "p", d: "M0 0" + " L1 1".repeat(J.LIMITS.maxPath), c: "#000" }] });
  assert.equal(long.doc.ops.length, 0);
});

test("parsePartial returns exactly the complete ops of a prefix, with their end offsets", () => {
  const full = J.validate(J.extract(text)).doc.ops;
  const p = J.parsePartial(text);
  assert.deepEqual(p.ops, full);
  assert.equal(p.w, 100);
  assert.deepEqual(p.bg, [255, 255, 255, 1]);
  assert.equal(p.ends.length, p.ops.length);
  for (let i = 1; i < p.ends.length; i++) assert.ok(p.ends[i] >= p.ends[i - 1]);
  // Every prefix yields a prefix of the final op list.
  for (let n = 0; n <= text.length; n += 7) {
    const q = J.parsePartial(text.slice(0, n));
    assert.deepEqual(q.ops, full.slice(0, q.ops.length));
    for (const end of q.ends) assert.ok(end <= n);
  }
  // Braces inside strings do not confuse the scanner.
  const tricky = '{"jsc":1,"w":10,"h":10,"ops":[{"o":"e","x":1,"y":1,"rx":1,"ry":1,"c":"#000","note":"}]{"},{"o":"e","x":2,"y":2,"rx":1,"ry":1,"c":"#fff"}]}';
  assert.equal(J.parsePartial(tricky).ops.length, 2);
});

test("stringify round-trips through validate", () => {
  const d = J.validate(J.extract(text)).doc;
  const again = J.validate(JSON.parse(J.stringify(d))).doc;
  assert.deepEqual(again, d);
  assert.ok(J.stringify(d).length < JSON.stringify(doc).length);
  // Splats are written back as compact batches, not one object per splat.
  const many = J.validate({ jsc: 1, w: 10, h: 10, ops: [{ o: "E", d: Array.from({ length: 50 }, (_, i) => [i, i, 2, 3, 0, "#102030", 0.5]) }] }).doc;
  const txt = J.stringify(many);
  assert.equal((txt.match(/"o"/g) || []).length, 1);
  assert.deepEqual(J.validate(JSON.parse(txt)).doc, many);
});

test("looksLikeJsc tells JSC streams from SVG streams", () => {
  assert.equal(J.looksLikeJsc(text.slice(text.indexOf("```"))), true);
  assert.equal(J.looksLikeJsc('{"jsc":1,"w":1'), true);
  assert.equal(J.looksLikeJsc("<svg viewBox='0 0 1 1'></svg>"), false);
});

test("pathPoints and geometry give finite cursor paths", () => {
  const pts = J.pathPoints("M10 10 h20 v20 l-5 5 c1 1 2 2 3 3 Q 1 1 2 2 A 5 5 0 0 1 40 40 z");
  assert.ok(pts.length > 10);
  assert.ok(pts.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
  assert.deepEqual(pts[1], [30, 10]);
  for (const op of J.validate(J.extract(text)).doc.ops) {
    const g = J.geometry(op);
    assert.ok(g.pts.length >= 1 && g.outlineLen >= 0 && g.fillLen >= 0);
    assert.ok(g.pts.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
  }
});

test("render draws through the canvas API only, with fallbacks when filter and blend are missing", () => {
  const calls = [];
  const grad = { addColorStop: (t, c) => calls.push(["stop", t, c]) };
  const ctx = new Proxy({ globalCompositeOperation: "source-over" }, {
    get(t, k) { if (k in t) return t[k]; if (k === "createRadialGradient" || k === "createLinearGradient") return () => grad; return (...a) => calls.push([k, ...a]); },
    set(t, k, v) { if (k === "globalCompositeOperation") return true; t[k] = v; calls.push(["set", k, v]); return true; },
  });
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  try {
    const d = J.validate(J.extract(text)).doc;
    const f = J.features(ctx);
    assert.deepEqual(f, { filter: false, blend: false });
    J.render(ctx, d, 0, null, f);
  } finally { delete globalThis.Path2D; }
  const names = new Set(calls.map((c) => c[0]));
  for (const k of ["fillRect", "arc", "fill", "stroke"]) assert.ok(names.has(k), k);
  assert.ok(!calls.some((c) => c[0] === "set" && c[1] === "filter"), "no filter without support");
  assert.ok(calls.filter((c) => c[0] === "stop").every((c) => /^rgba\(\d+,\d+,\d+,[\d.]+\)$/.test(c[2])));
});

test("jsc-core.js contains no dynamic code execution", () => {
  const src = fs.readFileSync(path.join(here, "..", "skills", "svg-open-drawer-live", "assets", "jsc-core.js"), "utf8");
  assert.ok(!/\beval\s*\(|new Function|Function\(|innerHTML|setTimeout\s*\(\s*["'\x60]|import\s*\(/.test(src));
});
