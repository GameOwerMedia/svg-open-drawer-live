/* JSC, "JavaScript Splatted Canvas": a declarative, versioned picture format made of canvas ops and soft splats.
 * UMD, no dependencies. Pure parts (validate, extract, parsePartial, geometry) run in Node and in the browser;
 * render() needs a CanvasRenderingContext2D (or any object with the same methods).
 *
 * Security: a JSC document is DATA. Nothing in it is ever executed: no eval, no Function, no script, no URLs, no
 * images, no fonts. Every op is rebuilt from an allow-list of keys, every number is clamped, colours must be hex,
 * path data may contain only SVG path letters and numbers, and documents, op counts and path lengths are capped.
 *
 * Format, version 1 (JSON; keys in this order help streaming, "ops" must come last):
 *   {"jsc":1, "w":512, "h":384, "bg":"#rrggbb", "ops":[ ... ]}
 * Ops ("o" picks the kind; "a" opacity 0..1, "m" blend mode, "b" blur in px are optional on every op):
 *   {"o":"e", "x","y", "rx","ry", "r":deg, "c":"#hex", "k":hardness 0..1}     one elliptical splat (k 0 = Gaussian)
 *   {"o":"E", "d":[[x,y,rx,ry,deg,"#hex",a], ...], "k":0..1}                     a batch of splats (compact form)
 *   {"o":"r", "x","y","w","h", "c":"#hex" | "g":gradient}                        rectangle
 *   {"o":"p", "d":"M0 0L10 10Z", "c":fill | "g":gradient, "s":stroke, "lw":px}   path (SVG path syntax)
 *   gradient: {"l":[x0,y0,x1,y1], "s":[[0,"#hex"],[1,"#hex"]]} or {"q":[cx,cy,r], "s":[...]} (radial)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JscCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = 1;
  const LIMITS = { maxBytes: 2000000, maxOps: 20000, maxSide: 4096, maxPath: 20000, maxStops: 16, maxBlur: 64 };
  const BLEND = new Set(["source-over", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity", "lighter"]);
  const PATH_OK = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/;

  const num = (v, lo, hi, d) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN; return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const r2 = (n) => Math.round(n * 100) / 100;

  /** "#rgb", "#rgba", "#rrggbb" or "#rrggbbaa" to [r, g, b, a] (a 0..1); anything else gives null. */
  function parseColor(s) {
    if (typeof s !== "string") return null;
    const m = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(s.trim());
    if (!m) return null;
    let h = m[1];
    if (h.length <= 4) h = h.split("").map((c) => c + c).join("");
    const v = (i) => parseInt(h.slice(i, i + 2), 16);
    return [v(0), v(2), v(4), h.length === 8 ? r2(v(6) / 255) : 1];
  }
  const css = (c, alpha) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + r2(Math.max(0, Math.min(1, c[3] * (alpha == null ? 1 : alpha)))) + ")";
  const hex = (c) => "#" + c.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("") + (c[3] < 1 ? Math.round(c[3] * 255).toString(16).padStart(2, "0") : "");

  function gradient(g, ctxSize) {
    if (!g || typeof g !== "object") return null;
    const S = ctxSize * 4, stops = [];
    for (const s of Array.isArray(g.s) ? g.s.slice(0, LIMITS.maxStops) : []) {
      if (!Array.isArray(s)) continue;
      const c = parseColor(s[1]);
      if (c) stops.push([num(s[0], 0, 1, 0), c]);
    }
    if (stops.length < 2) return null;
    if (Array.isArray(g.l) && g.l.length === 4) return { l: g.l.map((v) => num(v, -S, S, 0)), s: stops };
    if (Array.isArray(g.q) && g.q.length === 3) return { q: [num(g.q[0], -S, S, 0), num(g.q[1], -S, S, 0), num(g.q[2], 0.1, S, 1)], s: stops };
    return null;
  }

  /**
   * Validate one raw op against the document size. Returns an array of normalised ops (a splat batch expands to many)
   * or [] when the op is not allowed. Normalised ops: {o:"e"|"r"|"p", ...numbers, c:[r,g,b,a]|null, g, s, lw, a, m, b}.
   */
  function normOp(raw, w, h) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const S = Math.max(w, h), P = S * 2;
    const common = (o) => {
      o.a = num(raw.a, 0, 1, 1);
      if (typeof raw.m === "string" && BLEND.has(raw.m) && raw.m !== "source-over") o.m = raw.m;
      const b = num(raw.b, 0, LIMITS.maxBlur, 0);
      if (b > 0) o.b = r2(b);
      return o;
    };
    if (raw.o === "e") {
      const c = parseColor(raw.c);
      if (!c) return [];
      return [common({ o: "e", x: r2(num(raw.x, -P, P, 0)), y: r2(num(raw.y, -P, P, 0)), rx: r2(num(raw.rx, 0.25, P, 1)), ry: r2(num(raw.ry ?? raw.rx, 0.25, P, 1)), r: r2(num(raw.r, -3600, 3600, 0) % 360), c, k: r2(num(raw.k, 0, 1, 0)) })];
    }
    if (raw.o === "E") {
      const out = [], k = r2(num(raw.k, 0, 1, 0));
      for (const d of Array.isArray(raw.d) ? raw.d : []) {
        if (!Array.isArray(d) || d.length < 6) continue;
        const one = normOp({ o: "e", x: d[0], y: d[1], rx: d[2], ry: d[3], r: d[4], c: d[5], a: d.length > 6 ? d[6] : 1, k, m: raw.m, b: raw.b }, w, h);
        if (one.length) out.push(one[0]);
      }
      return out;
    }
    if (raw.o === "r") {
      const g = gradient(raw.g, S), c = g ? null : parseColor(raw.c);
      if (!g && !c) return [];
      const o = { o: "r", x: r2(num(raw.x, -P, P, 0)), y: r2(num(raw.y, -P, P, 0)), w: r2(num(raw.w, 0, P * 2, 0)), h: r2(num(raw.h, 0, P * 2, 0)), c };
      if (g) o.g = g;
      return o.w > 0 && o.h > 0 ? [common(o)] : [];
    }
    if (raw.o === "p") {
      const d = typeof raw.d === "string" ? raw.d.trim() : "";
      if (!d || d.length > LIMITS.maxPath || !PATH_OK.test(d) || !/^[Mm]/.test(d)) return [];
      const g = gradient(raw.g, S), c = g ? null : parseColor(raw.c), s = parseColor(raw.s);
      if (!g && !c && !s) return [];
      const o = { o: "p", d, c, s, lw: r2(num(raw.lw, 0, S / 4, 1)) };
      if (g) o.g = g;
      return [common(o)];
    }
    return [];
  }

  /**
   * Validate a parsed JSC object. Returns {ok, doc, errors, warnings}; doc is the normalised document
   * {jsc:1, w, h, bg:[r,g,b,a], ops:[...]} and contains only allowed, clamped values.
   */
  function validate(obj) {
    const errors = [], warnings = [];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { ok: false, doc: null, errors: ["not an object"], warnings };
    if (obj.jsc !== VERSION) errors.push("unsupported version: " + JSON.stringify(obj.jsc));
    const w = Math.round(num(obj.w, 1, LIMITS.maxSide, NaN)), h = Math.round(num(obj.h, 1, LIMITS.maxSide, NaN));
    if (!(w > 0 && h > 0)) errors.push("w and h must be numbers between 1 and " + LIMITS.maxSide);
    if (errors.length) return { ok: false, doc: null, errors, warnings };
    const bg = parseColor(obj.bg) || [255, 255, 255, 1];
    const ops = [];
    let dropped = 0;
    for (const raw of Array.isArray(obj.ops) ? obj.ops : []) {
      const n = normOp(raw, w, h);
      if (!n.length) dropped++;
      for (const o of n) { if (ops.length >= LIMITS.maxOps) { warnings.push("op limit reached: " + LIMITS.maxOps); break; } ops.push(o); }
      if (ops.length >= LIMITS.maxOps) break;
    }
    if (dropped) warnings.push(dropped + " op(s) dropped (unknown kind, bad colour or bad path)");
    return { ok: true, doc: { jsc: VERSION, w, h, bg, ops }, errors, warnings };
  }

  /** Cut the JSON object out of model text (code fences and prose around it are ignored). Returns the object or null. */
  function extract(text) {
    if (typeof text !== "string" || text.length > LIMITS.maxBytes * 2) return null;
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a < 0 || b <= a || b - a + 1 > LIMITS.maxBytes) return null;
    try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
  }

  /** True when a stream looks like JSC rather than SVG: its first non-space character after optional fences is "{". */
  function looksLikeJsc(text) {
    const t = String(text || "").replace(/^\s*(\x60\x60\x60[a-zA-Z]*\s*)?/, "");
    return t.startsWith("{") && /"jsc"\s*:/.test(t.slice(0, 200));
  }

  /**
   * Parse a possibly incomplete stream: the header keys before "ops" and every op whose closing brace has arrived.
   * Returns {w, h, bg, ops, ends}; ends[i] is the text offset at which ops[i] was complete (for timing the replay).
   * The ops equal validate(extract(text)).doc.ops for a complete document.
   */
  function parsePartial(text) {
    text = String(text || "");
    const k = text.search(/"ops"\s*:\s*\[/);
    const head = k >= 0 ? text.slice(0, k) : text;
    const grab = (key) => { const m = new RegExp('"' + key + '"\\s*:\\s*("[^"]*"|-?[\\d.]+)').exec(head); return m ? JSON.parse(m[1]) : undefined; };
    const w = Math.round(num(grab("w"), 1, LIMITS.maxSide, NaN)), h = Math.round(num(grab("h"), 1, LIMITS.maxSide, NaN));
    const out = { w: w > 0 ? w : null, h: h > 0 ? h : null, bg: parseColor(grab("bg")) || [255, 255, 255, 1], ops: [], ends: [] };
    if (k < 0 || !out.w || !out.h || grab("jsc") !== VERSION) return out;
    let i = text.indexOf("[", k) + 1, depth = 0, start = -1, inStr = false, esc = false;
    for (; i < text.length && i < LIMITS.maxBytes; i++) {
      const ch = text[i];
      if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') { inStr = true; continue; }
      if (ch === "{" || ch === "[") { if (depth === 0) start = i; depth++; continue; }
      if (ch === "}" || ch === "]") {
        if (depth === 0) break; // end of the ops array
        depth--;
        if (depth === 0 && start >= 0) {
          let raw = null;
          try { raw = JSON.parse(text.slice(start, i + 1)); } catch { raw = null; }
          for (const o of normOp(raw, out.w, out.h)) { if (out.ops.length >= LIMITS.maxOps) break; out.ops.push(o); out.ends.push(i + 1); }
          start = -1;
        }
      }
    }
    return out;
  }

  /** Compact JSON of a normalised document (what a page would ship). Colours go back to hex. */
  function stringify(doc) {
    const op = (o) => {
      const r = Object.assign({}, o);
      if (r.c) r.c = hex(r.c); else delete r.c;
      if (r.s) r.s = hex(r.s); else delete r.s;
      if (r.g) r.g = Object.assign({}, r.g, { s: r.g.s.map(([t, c]) => [t, hex(c)]) });
      if (r.o === "e" && !r.k) delete r.k;
      if (r.o !== "p") delete r.lw;
      if (r.a === 1) delete r.a;
      return r;
    };
    // Consecutive splats with the same hardness, blend and blur go back into one compact "E" batch.
    const ops = [];
    for (const o of doc.ops) {
      const prev = ops[ops.length - 1];
      if (o.o === "e") {
        const row = [o.x, o.y, o.rx, o.ry, o.r, hex(o.c)];
        if (o.a !== 1) row.push(o.a);
        if (prev && prev.o === "E" && prev._k === (o.k || 0) && prev._m === o.m && prev._b === o.b) { prev.d.push(row); continue; }
        const E = { o: "E", d: [row], _k: o.k || 0, _m: o.m, _b: o.b };
        ops.push(E);
      } else ops.push(op(o));
    }
    const clean = ops.map((o) => {
      if (o.o !== "E") return o;
      // A lone splat stays a plain "e" op (shorter than a one-row batch).
      const one = o.d.length === 1 ? o.d[0] : null;
      const r = one ? { o: "e", x: one[0], y: one[1], rx: one[2], ry: one[3], r: one[4], c: one[5] } : { o: "E", d: o.d };
      if (one && one.length > 6) r.a = one[6];
      if (o._k) r.k = o._k;
      if (o._m) r.m = o._m;
      if (o._b) r.b = o._b;
      return r;
    });
    return JSON.stringify({ jsc: VERSION, w: doc.w, h: doc.h, bg: hex(doc.bg), ops: clean });
  }

  // ---------- geometry for the painting cursor ----------

  /** Rough polyline of SVG path data: endpoints of every command, curves sampled. Used only to move the cursor. */
  function pathPoints(d) {
    const toks = String(d).match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
    const pts = [];
    let i = 0, cmd = "M", x = 0, y = 0, sx = 0, sy = 0;
    const n = () => Number(toks[i++]);
    const isNum = () => i < toks.length && !/^[A-Za-z]$/.test(toks[i]);
    const bez = (p) => { const [x0, y0] = [x, y]; for (let s = 1; s <= 8; s++) { const t = s / 8, u = 1 - t; let px, py; if (p.length === 4) { px = u * u * x0 + 2 * u * t * p[0] + t * t * p[2]; py = u * u * y0 + 2 * u * t * p[1] + t * t * p[3]; } else { px = u * u * u * x0 + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t * t * t * p[4]; py = u * u * u * y0 + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t * t * t * p[5]; } pts.push([px, py]); } };
    let guard = 0;
    while (i < toks.length && guard++ < 100000 && pts.length < 5000) {
      if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++];
      const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
      if (C === "Z") { x = sx; y = sy; pts.push([x, y]); if (!isNum()) continue; }
      if (!isNum()) { i++; continue; }
      if (C === "M") { x = ox + n(); y = oy + n(); sx = x; sy = y; pts.push([x, y]); cmd = rel ? "l" : "L"; }
      else if (C === "L" || C === "T") { x = ox + n(); y = oy + n(); pts.push([x, y]); }
      else if (C === "H") { x = ox + n(); pts.push([x, y]); }
      else if (C === "V") { y = oy + n(); pts.push([x, y]); }
      else if (C === "C") { const p = [ox + n(), oy + n(), ox + n(), oy + n(), ox + n(), oy + n()]; bez(p); x = p[4]; y = p[5]; }
      else if (C === "S" || C === "Q") { const p = [ox + n(), oy + n(), ox + n(), oy + n()]; bez(p); x = p[2]; y = p[3]; }
      else if (C === "A") { n(); n(); n(); n(); n(); x = ox + n(); y = oy + n(); pts.push([x, y]); }
      else i++;
      if (!pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return [];
    }
    return pts;
  }

  const plen = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };

  /**
   * Cursor geometry of one normalised op in document units: {pts, center:[x,y], outlineLen, fillLen, box}.
   * Splat: a short spiral from its centre to its rim. Rectangle: its outline. Path: its polyline.
   */
  function geometry(op) {
    if (op.o === "e") {
      const pts = [], turns = 1.5, steps = 18, rot = (op.r * Math.PI) / 180, cr = Math.cos(rot), sr = Math.sin(rot);
      for (let s = 0; s <= steps; s++) { const f = s / steps, a = f * turns * 2 * Math.PI, ex = Math.cos(a) * op.rx * f, ey = Math.sin(a) * op.ry * f; pts.push([op.x + ex * cr - ey * sr, op.y + ex * sr + ey * cr]); }
      const R = Math.max(op.rx, op.ry);
      return { pts, center: [op.x, op.y], outlineLen: plen(pts), fillLen: 0, box: { x: op.x - R, y: op.y - R, w: 2 * R, h: 2 * R } };
    }
    if (op.o === "r") {
      const pts = [[op.x, op.y], [op.x + op.w, op.y], [op.x + op.w, op.y + op.h], [op.x, op.y + op.h], [op.x, op.y]];
      return { pts, center: [op.x + op.w / 2, op.y + op.h / 2], outlineLen: plen(pts), fillLen: op.w * op.h / Math.max(8, Math.min(op.w, op.h) / 4), box: { x: op.x, y: op.y, w: op.w, h: op.h } };
    }
    const pts = pathPoints(op.d);
    if (!pts.length) return { pts: [ [0, 0] ], center: [0, 0], outlineLen: 0, fillLen: 0, box: { x: 0, y: 0, w: 0, h: 0 } };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, filled = !!(op.c || op.g);
    return { pts, center: [(x0 + x1) / 2, (y0 + y1) / 2], outlineLen: plen(pts), fillLen: filled ? (box.w * box.h) / Math.max(8, Math.min(box.w, box.h) / 4) : 0, box };
  }

  // ---------- rendering (browser) ----------

  /** What this canvas context supports; every experimental feature has a fallback. */
  function features(ctx) {
    const f = { filter: false, blend: false };
    try { f.filter = typeof ctx.filter === "string"; } catch { f.filter = false; }
    try { const o = ctx.globalCompositeOperation; ctx.globalCompositeOperation = "multiply"; f.blend = ctx.globalCompositeOperation === "multiply"; ctx.globalCompositeOperation = o; } catch { f.blend = false; }
    return f;
  }

  /**
   * A 2D context for a canvas, using wide colour (display-p3) when the screen supports it and the
   * willReadFrequently hint when pixels will be read back. Falls back to a plain 2D context.
   */
  function context2d(canvas, opt) {
    const o = opt || {}, attrs = {};
    try { if (o.p3 !== false && typeof matchMedia === "function" && matchMedia("(color-gamut: p3)").matches) attrs.colorSpace = "display-p3"; } catch { /* no matchMedia */ }
    if (o.readback) attrs.willReadFrequently = true;
    let ctx = null;
    try { ctx = canvas.getContext("2d", attrs); } catch { ctx = null; }
    return ctx || canvas.getContext("2d");
  }

  function paint(ctx, spec, fallback, alpha) {
    if (spec) {
      const G = spec.l ? ctx.createLinearGradient(spec.l[0], spec.l[1], spec.l[2], spec.l[3]) : ctx.createRadialGradient(spec.q[0], spec.q[1], 0, spec.q[0], spec.q[1], spec.q[2]);
      for (const [t, c] of spec.s) G.addColorStop(t, css(c, alpha));
      return G;
    }
    return fallback ? css(fallback, alpha) : null;
  }

  /**
   * Draw one normalised op. The context must already be in document units. opt.alpha scales its opacity (0..1) and
   * opt.grow scales a splat's radius (the painting cursor uses both for the op being painted).
   */
  function drawOp(ctx, op, opt, feat) {
    const o = opt || {}, f = feat || features(ctx), alpha = op.a * (o.alpha == null ? 1 : o.alpha);
    if (alpha <= 0) return;
    ctx.save();
    if (op.m && f.blend) ctx.globalCompositeOperation = op.m;
    if (op.b && f.filter) ctx.filter = "blur(" + op.b + "px)";
    if (op.o === "e") {
      const g = o.grow == null ? 1 : Math.max(0.05, o.grow);
      ctx.translate(op.x, op.y);
      ctx.rotate((op.r * Math.PI) / 180);
      ctx.scale(op.rx * g, op.ry * g);
      // A Gaussian falls to ~1 % at the rim (3 sigma); hardness k moves the falloff towards a solid ellipse.
      const G = ctx.createRadialGradient(0, 0, 0, 0, 0, 1), k = op.k || 0;
      for (const t of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
        const soft = Math.exp(-4.5 * t * t), hard = t < 0.98 ? 1 : 0;
        G.addColorStop(t, css(op.c, alpha * (t === 1 ? 0 : soft * (1 - k) + hard * k)));
      }
      ctx.fillStyle = G;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, 2 * Math.PI);
      ctx.fill();
    } else if (op.o === "r") {
      ctx.fillStyle = paint(ctx, op.g, op.c, alpha);
      ctx.fillRect(op.x, op.y, op.w, op.h);
    } else if (op.o === "p" && typeof Path2D === "function") {
      const p = new Path2D(op.d);
      const fill = paint(ctx, op.g, op.c, alpha);
      if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
      if (op.s && op.lw > 0) { ctx.strokeStyle = css(op.s, alpha); ctx.lineWidth = op.lw; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke(p); }
    }
    ctx.restore();
  }

  /** Fill the background and draw ops [from, to) of a normalised document. The context must be in document units. */
  function render(ctx, doc, from, to, feat) {
    const f = feat || features(ctx);
    if (!from) { ctx.save(); ctx.fillStyle = css(doc.bg); ctx.fillRect(0, 0, doc.w, doc.h); ctx.restore(); }
    const end = Math.min(doc.ops.length, to == null ? doc.ops.length : to);
    for (let i = from || 0; i < end; i++) drawOp(ctx, doc.ops[i], null, f);
  }

  return { VERSION, LIMITS, BLEND, parseColor, validate, extract, looksLikeJsc, parsePartial, stringify, pathPoints, geometry, features, context2d, drawOp, render };
});
