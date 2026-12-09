/* Timing and geometry helpers for the painting cursor (UMD, no dependencies, no DOM). Used by painter.js and the tests. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PaintCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Speeds in SVG user units (the drawings use a 1024 wide viewBox) per second of screen time, durations in seconds of screen time.
  const DEFAULTS = { outlineSpeed: 1800, fillSpeed: 5200, travelSpeed: 3600, minDur: 0.1, maxDur: 1.4, minTravel: 0.05, maxTravel: 0.3, stretch: 2.5 };

  /**
   * Index a recorded stream. events: [{t, c}] as written by draw.mjs (reasoning events {t, r} are ignored).
   * Returns the content text and arrival(offset): the time at which text.slice(0, offset) had fully arrived.
   */
  function streamIndex(events) {
    let text = "";
    const ends = [], times = [];
    for (const e of events || []) if (e && typeof e.c === "string" && e.c) { text += e.c; ends.push(text.length); times.push(Number(e.t) || 0); }
    function arrival(offset) {
      if (!ends.length) return 0;
      if (offset <= 0) return times[0];
      let lo = 0, hi = ends.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid] >= offset) hi = mid; else lo = mid + 1; }
      return times[lo];
    }
    return { text, arrival, first: times.length ? times[0] : 0, last: times.length ? times[times.length - 1] : 0 };
  }

  /** Distance between hatch passes for a box: a quarter of its short side, kept between 5 and 64 units. */
  function spacingFor(box) {
    const s = Math.min(box.w, box.h) / 4;
    return Math.max(5, Math.min(64, s || 5));
  }

  /**
   * Zigzag hatch over a box {x, y, w, h}: passes run along the long side, alternate direction and sit at the centres of
   * n equal bands (at most 400). A round-capped stroke at least as wide as one band (box short side / n) covers the box.
   */
  function hatch(box, spacing) {
    const { x, y, w, h } = box;
    if (!(w > 0 && h > 0) || !(spacing > 0)) return [];
    const horiz = w >= h, along = horiz ? w : h, across = horiz ? h : w;
    const n = Math.min(400, Math.max(1, Math.ceil(across / spacing))), band = across / n, pts = [];
    for (let i = 0; i < n; i++) {
      const c = band * (i + 0.5), a0 = i % 2 ? along : 0, a1 = i % 2 ? 0 : along;
      if (horiz) pts.push([x + a0, y + c], [x + a1, y + c]);
      else pts.push([x + c, y + a0], [x + c, y + a1]);
    }
    return pts;
  }

  /** Cumulative lengths of a polyline [[x, y], ...]; the last entry is the total length. */
  function cumulative(pts) {
    const out = [];
    let acc = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      out.push(acc);
    }
    return out;
  }

  /** Point at length l along a polyline with precomputed cumulative lengths. Index of the segment end is returned too. */
  function pointAt(pts, cum, l) {
    if (!pts.length) return { x: 0, y: 0, i: 0 };
    if (l <= 0) return { x: pts[0][0], y: pts[0][1], i: 0 };
    const total = cum[cum.length - 1];
    if (l >= total) { const p = pts[pts.length - 1]; return { x: p[0], y: p[1], i: pts.length - 1 }; }
    let lo = 1, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] >= l) hi = mid; else lo = mid + 1; }
    const a = pts[lo - 1], b = pts[lo], seg = cum[lo] - cum[lo - 1], f = seg > 0 ? (l - cum[lo - 1]) / seg : 1;
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, i: lo };
  }

  /**
   * Screen-time budget of one element: travel to it, trace its outline, hatch its fill.
   * item: {outlineLen, fillLen, travel} in user units. The painting part is clamped to [minDur, maxDur]; when the element
   * is filled, the outline gets between 25 % and 60 % of it. Travel is clamped to [minTravel, maxTravel].
   */
  function budget(item, opt) {
    const o = Object.assign({}, DEFAULTS, opt);
    const outline = Math.max(0, item.outlineLen || 0) / o.outlineSpeed;
    const fill = (item.fillLen || 0) > 0 ? item.fillLen / o.fillSpeed : 0;
    const raw = outline + fill;
    const paint = Math.min(o.maxDur, Math.max(o.minDur, raw));
    let share = raw > 0 ? outline / raw : 1;
    share = fill > 0 ? Math.min(0.6, Math.max(0.25, share)) : 1;
    const travel = Math.min(o.maxTravel, Math.max(o.minTravel, Math.max(0, item.travel || 0) / o.travelSpeed));
    return { travel, outline: paint * share, fill: paint * (1 - share) };
  }

  /**
   * Plan when each element is painted, in stream time.
   * items: [{arrive, outlineLen, fillLen, travel}] in document order; arrive is the stream time at which the element's
   * tag was complete. opt.end: stream time by which everything must be painted. opt.scale: stream seconds per screen
   * second (player speed, or stream span / dur on the grid), so budgets stay constant on screen.
   * One cursor paints elements one after another; no element starts before it arrived. If the budgets do not fit
   * before end, every duration is divided by the smallest common factor that makes them fit. Idle time before the next
   * element arrives is used to paint slower, up to opt.stretch times the budget.
   * Returns {speed, items: [{start, travelEnd, outlineEnd, end}]}.
   */
  function schedule(items, opt) {
    const o = Object.assign({}, DEFAULTS, opt);
    const scale = o.scale > 0 ? o.scale : 1, n = items.length;
    const parts = items.map((it) => budget(it, o));
    const tot = parts.map((b) => (b.travel + b.outline + b.fill) * scale);
    const finish = (s) => { let cur = -Infinity; for (let k = 0; k < n; k++) cur = Math.max(items[k].arrive, cur) + tot[k] / s; return cur; };
    let speed = 1;
    if (n && o.end != null && finish(1) > o.end) {
      let lo = 1, hi = 2;
      while (finish(hi) > o.end && hi < 1e9) hi *= 2;
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (finish(m) > o.end) lo = m; else hi = m; }
      speed = hi;
    }
    const out = [];
    let cur = -Infinity;
    for (let k = 0; k < n; k++) {
      const start = Math.max(items[k].arrive, cur), base = tot[k] / speed;
      const next = k + 1 < n ? items[k + 1].arrive : o.end != null ? o.end : start + base;
      const d = next - start > base ? Math.min(base * o.stretch, next - start) : base;
      const f = tot[k] > 0 ? d / tot[k] : 0, b = parts[k];
      const travelEnd = start + b.travel * scale * f, outlineEnd = travelEnd + b.outline * scale * f;
      out.push({ start, travelEnd, outlineEnd, end: start + d });
      cur = start + d;
    }
    return { speed, items: out };
  }

  /**
   * Where the cursor is at stream time t. Returns {done, cur, phase, p}: done elements are finished; cur is the element
   * being painted (or -1); phase is "travel", "outline", "fill", "idle" (waiting for the next element) or "end"; p is 0..1.
   */
  function locate(plan, t) {
    const P = plan.items || plan, n = P.length;
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (P[mid].end <= t) lo = mid + 1; else hi = mid; }
    if (lo >= n) return { done: n, cur: -1, phase: "end", p: 1 };
    const e = P[lo];
    if (t < e.start) return { done: lo, cur: -1, phase: "idle", p: 0 };
    const frac = (a, b) => (b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : 1);
    if (t < e.travelEnd) return { done: lo, cur: lo, phase: "travel", p: frac(e.start, e.travelEnd) };
    if (t < e.outlineEnd) return { done: lo, cur: lo, phase: "outline", p: frac(e.travelEnd, e.outlineEnd) };
    return { done: lo, cur: lo, phase: "fill", p: frac(e.outlineEnd, e.end) };
  }

  return { DEFAULTS, streamIndex, spacingFor, hatch, cumulative, pointAt, budget, schedule, locate };
});
