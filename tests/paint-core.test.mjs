import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { root, skill } from "./helpers.mjs";

const req = createRequire(import.meta.url);
const PC = req(path.join(skill, "assets", "paint-core.js"));
const { drawableSpans, sanitizeSvg, closeSvg, countShapes } = req(path.join(skill, "assets", "svg-core.js"));
const EPS = 1e-6;

function examples() {
  const out = [];
  const dir = path.join(root, "examples");
  for (const d of fs.readdirSync(dir)) for (const f of fs.readdirSync(path.join(dir, d)).filter((x) => x.endsWith(".log.jsonl"))) {
    const log = fs.readFileSync(path.join(dir, d, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    out.push({ name: d + "/" + f, log });
  }
  return out;
}

test("streamIndex rebuilds the content and tells when each prefix had arrived", () => {
  const idx = PC.streamIndex([{ t: 0.5, r: 12 }, { t: 1, c: "<svg>" }, { t: 2, c: "<rect/>" }, { t: 3.5, c: "</svg>" }]);
  assert.equal(idx.text, "<svg><rect/></svg>");
  assert.equal(idx.arrival(0), 1);
  assert.equal(idx.arrival(5), 1);
  assert.equal(idx.arrival(6), 2);
  assert.equal(idx.arrival(12), 2);
  assert.equal(idx.arrival(13), 3.5);
  assert.equal(idx.arrival(999), 3.5);
  assert.deepEqual([idx.first, idx.last], [1, 3.5]);
  assert.equal(PC.streamIndex([]).arrival(10), 0);
});

test("drawableSpans lists painted shapes in document order and skips defs, clip paths, masks and dropped content", () => {
  const src = '<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0"/></linearGradient><path d="M0 0"/></defs>' +
    '<rect width="10" height="10"/><clipPath id="c"><circle r="2"/></clipPath><g transform="translate(1 1)"><circle cx="5" cy="5" r="2"/>' +
    '<path d="M0 0 L5 5"><title>x</title></path></g><text>hi</text><a href="#"><ellipse rx="1" ry="1"/></a><line x1="0" y1="0" x2="1" y2="1"/></svg>';
  const spans = drawableSpans(src);
  assert.deepEqual(spans.map((s) => s.tag), ["rect", "circle", "path", "line"]);
  for (const s of spans) {
    assert.ok(src.slice(s.start).startsWith("<" + s.tag));
    assert.ok(s.end > s.start);
  }
  assert.ok(src.slice(0, spans[2].end).endsWith("</path>"), "an element with children ends after its end tag");
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i].start >= spans[i - 1].end);
});

test("drawableSpans agrees with the sanitised copy on every recorded example (same shapes, same order)", () => {
  let n = 0;
  for (const ex of examples()) {
    const text = PC.streamIndex(ex.log).text, spans = drawableSpans(text);
    assert.ok(spans.length > 5, ex.name);
    const again = drawableSpans(sanitizeSvg(text));
    assert.deepEqual(again.map((s) => s.tag), spans.map((s) => s.tag), ex.name + ": sanitised copy has other shapes");
    assert.ok(spans.length <= countShapes(text));
    for (let i = 1; i < spans.length; i++) assert.ok(spans[i].end > spans[i - 1].end, ex.name);
    // Every prefix that ends with a shape is a document the browser accepts.
    const mid = spans[Math.floor(spans.length / 2)];
    assert.match(closeSvg(text.slice(0, mid.end)), /<\/svg>$/);
    n++;
  }
  assert.ok(n >= 15, "expected at least 15 example logs, found " + n);
});

test("hatch passes cover their box for a stroke as wide as the spacing", () => {
  for (const box of [{ x: 10, y: 20, w: 300, h: 80 }, { x: -5, y: 0, w: 40, h: 260 }, { x: 0, y: 0, w: 7, h: 7 }]) {
    const sp = PC.spacingFor(box), pts = PC.hatch(box, sp);
    assert.ok(pts.length >= 2 && pts.length % 2 === 0);
    const dist = (p, a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, u = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
    };
    for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
      const p = [box.x + (box.w * i) / 20, box.y + (box.h * j) / 20];
      let best = Infinity;
      for (let k = 1; k < pts.length; k++) best = Math.min(best, dist(p, pts[k - 1], pts[k]));
      assert.ok(best <= sp / 2 + EPS, `point ${p} is ${best} from the hatch (spacing ${sp})`);
    }
  }
  assert.deepEqual(PC.hatch({ x: 0, y: 0, w: 0, h: 5 }, 3), []);
  assert.ok(PC.spacingFor({ w: 1000, h: 1000 }) <= 64 && PC.spacingFor({ w: 1, h: 1 }) >= 5);
});

test("cumulative and pointAt walk a polyline by length", () => {
  const pts = [[0, 0], [10, 0], [10, 10]], cum = PC.cumulative(pts);
  assert.deepEqual(cum, [0, 10, 20]);
  assert.deepEqual([PC.pointAt(pts, cum, 5).x, PC.pointAt(pts, cum, 5).y], [5, 0]);
  assert.deepEqual([PC.pointAt(pts, cum, 15).x, PC.pointAt(pts, cum, 15).y], [10, 5]);
  assert.deepEqual([PC.pointAt(pts, cum, -1).x, PC.pointAt(pts, cum, 99).y], [0, 10]);
});

test("budget clamps painting time, splits it between outline and fill and clamps travel", () => {
  const o = PC.DEFAULTS;
  const tiny = PC.budget({ outlineLen: 1, fillLen: 0, travel: 0 });
  assert.ok(Math.abs(tiny.outline - o.minDur) < EPS && tiny.fill === 0 && tiny.travel === o.minTravel);
  const huge = PC.budget({ outlineLen: 1e6, fillLen: 1e6, travel: 1e6 });
  assert.ok(Math.abs(huge.outline + huge.fill - o.maxDur) < EPS && huge.travel === o.maxTravel);
  for (const it of [{ outlineLen: 3000, fillLen: 10 }, { outlineLen: 10, fillLen: 9000 }]) {
    const b = PC.budget(it), share = b.outline / (b.outline + b.fill);
    assert.ok(share >= 0.25 - EPS && share <= 0.6 + EPS, "outline share " + share);
  }
});

function check(items, plan, end) {
  let prev = -Infinity;
  plan.items.forEach((p, k) => {
    assert.ok(p.start >= items[k].arrive - EPS, "element " + k + " starts before its tag arrived");
    assert.ok(p.start >= prev - EPS, "elements overlap at " + k);
    assert.ok(p.start <= p.travelEnd + EPS && p.travelEnd <= p.outlineEnd + EPS && p.outlineEnd <= p.end + EPS);
    prev = p.end;
  });
  if (end != null && items.length) assert.ok(prev <= end + 1e-4, "finished at " + prev + " after end " + end);
}

test("schedule keeps budgets when there is room and never starts an element before it arrived", () => {
  const items = [0, 2, 4, 6].map((arrive) => ({ arrive, outlineLen: 900, fillLen: 0, travel: 300 }));
  const plan = PC.schedule(items, { end: 10 });
  check(items, plan, 10);
  assert.equal(plan.speed, 1);
  assert.deepEqual(plan.items.map((p) => p.start), [0, 2, 4, 6]);
});

test("schedule compresses a burst so the last element is finished by the end", () => {
  const items = Array.from({ length: 200 }, (_, k) => ({ arrive: 5 + k * 0.001, outlineLen: 2000, fillLen: 4000, travel: 500 }));
  const plan = PC.schedule(items, { end: 8 });
  check(items, plan, 8);
  assert.ok(plan.speed > 1);
  assert.ok(Math.abs(plan.items[199].end - 8) < 0.01, "uses the time it has");
});

test("schedule converts screen budgets to stream time with scale and stretches into idle gaps", () => {
  const items = [{ arrive: 0, outlineLen: 1800, fillLen: 0, travel: 0 }, { arrive: 100, outlineLen: 1800, fillLen: 0, travel: 0 }];
  const b = PC.budget(items[0]);
  const plan = PC.schedule(items, { end: 200, scale: 4, stretch: 1 });
  check(items, plan, 200);
  assert.ok(Math.abs(plan.items[0].end - plan.items[0].start - (b.travel + b.outline) * 4) < EPS);
  const stretched = PC.schedule(items, { end: 200, scale: 4, stretch: 2.5 });
  assert.ok(Math.abs(stretched.items[0].end - stretched.items[0].start - (b.travel + b.outline) * 4 * 2.5) < EPS);
  const tight = PC.schedule([{ arrive: 0, outlineLen: 180, fillLen: 0 }, { arrive: 0.3, outlineLen: 10, fillLen: 0 }], { end: 5, stretch: 3 });
  assert.ok(tight.items[0].end > 0.15 + EPS && tight.items[0].end <= 0.3 + EPS, "stretching uses the gap but never delays the next element");
  assert.ok(Math.abs(tight.items[1].start - 0.3) < EPS);
});

test("schedule fits recorded streams: everything painted after it arrived and before the panel ends", () => {
  for (const ex of examples()) {
    const idx = PC.streamIndex(ex.log), spans = drawableSpans(idx.text);
    const items = spans.map((s, k) => ({ arrive: idx.arrival(s.end), outlineLen: 600 + (k % 7) * 300, fillLen: 2000, travel: 400 }));
    const end = idx.last + Math.max(0.8, 0.03 * idx.last);
    check(items, PC.schedule(items, { end, scale: idx.last / 40 }), end);
  }
});

test("locate reports finished elements, the current one, its phase and progress", () => {
  const plan = { items: [{ start: 1, travelEnd: 1.5, outlineEnd: 2.5, end: 3 }, { start: 5, travelEnd: 5, outlineEnd: 6, end: 6 }] };
  assert.deepEqual(PC.locate(plan, 0), { done: 0, cur: -1, phase: "idle", p: 0 });
  assert.deepEqual(PC.locate(plan, 1.25), { done: 0, cur: 0, phase: "travel", p: 0.5 });
  assert.deepEqual(PC.locate(plan, 2), { done: 0, cur: 0, phase: "outline", p: 0.5 });
  assert.deepEqual(PC.locate(plan, 2.75), { done: 0, cur: 0, phase: "fill", p: 0.5 });
  assert.deepEqual(PC.locate(plan, 4), { done: 1, cur: -1, phase: "idle", p: 0 });
  assert.deepEqual(PC.locate(plan, 5.5), { done: 1, cur: 1, phase: "outline", p: 0.5 });
  assert.deepEqual(PC.locate(plan, 6), { done: 2, cur: -1, phase: "end", p: 1 });
  assert.equal(PC.locate({ items: [] }, 3).phase, "end");
});
