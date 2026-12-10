/*
 * Painting cursor for the viewer pages (cursor=1 on player.html and grid.html).
 *
 * A brush-shaped pointer paints every drawable element of the model's SVG, one after another:
 *   1. it travels to the element,
 *   2. traces the element's outline (positions from getPointAtLength, so the cursor follows the real geometry),
 *   3. for filled elements, hatches across the element's bounding box until the fill is complete.
 * Only what the cursor has passed over becomes visible. The pixels are still the model's own SVG: for element k the page
 * rasterises the stream prefix that ends with element k (in an isolated image, like the plain viewer) and shows it through
 * a mask made of the cursor's trail, on top of the prefix that ends with element k-1.
 * Geometry is measured on a reduced copy rebuilt by SvgCore.sanitizeSvg; no model markup is inserted into this document.
 * Timing comes from the recorded stream: an element is painted only after its tag arrived (PaintCore.schedule).
 */
(function (root) {
  "use strict";
  const SHAPES = "path,circle,ellipse,rect,polygon,polyline,line";
  const HIDDEN = new Set(["defs", "clipPath", "mask", "pattern", "symbol", "marker", "filter"]);
  const NS = "http://www.w3.org/2000/svg";
  const PC = () => root.PaintCore, SC = () => root.SvgCore;

  /**
   * Rebuild model-written SVG from an allow-list (SvgCore.sanitizeSvg: no style, script, links, ids or event handlers),
   * parse it as XML and strip anything that can still run code, before it touches this document.
   * The copy is used for geometry only and is removed after measuring.
   */
  function safeSvg(text) {
    const clean = root.SvgCore && root.SvgCore.sanitizeSvg(text);
    if (!clean) return null;
    const doc = new DOMParser().parseFromString(clean, "image/svg+xml");
    const r = doc.documentElement;
    if (!r || r.localName !== "svg" || doc.querySelector("parsererror")) return null;
    r.querySelectorAll("script,foreignObject,iframe,object,embed,audio,video,a,animate,set").forEach((n) => n.remove());
    for (const el of [r, ...r.querySelectorAll("*")]) {
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
        if (n.startsWith("on") || ((n === "href" || n.endsWith(":href")) && !v.startsWith("#")) || v.startsWith("javascript:")) el.removeAttribute(a.name);
      }
    }
    return document.importNode(r, true);
  }

  function viewBoxOf(svg) {
    const vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb.every(isFinite) && vb[2] > 0 && vb[3] > 0) return { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
    const w = parseFloat(svg.getAttribute("width")) || 1024, h = parseFloat(svg.getAttribute("height")) || 1024;
    return { x: 0, y: 0, w, h };
  }

  /** Transform from an element's own coordinates to the root's user space (all transform attributes on the way up). */
  function matrixTo(el, top) {
    let m = new DOMMatrix();
    for (let n = el; n && n !== top; n = n.parentNode) {
      const list = n.transform && n.transform.baseVal;
      const c = list && list.numberOfItems ? list.consolidate() : null;
      if (c) { const x = c.matrix; m = new DOMMatrix([x.a, x.b, x.c, x.d, x.e, x.f]).multiply(m); }
    }
    return m;
  }

  function hiddenAncestor(el, top) {
    for (let n = el.parentNode; n && n !== top; n = n.parentNode) if (HIDDEN.has(n.localName)) return true;
    return false;
  }

  /** Outline samples, box, fill and brush colour of one sanitized element, in root user units. */
  function measure(el, top, vb) {
    const m = matrixTo(el, top), tp = (x, y) => { const p = m.transformPoint(new DOMPoint(x, y)); return [p.x, p.y]; };
    let outline = [];
    try {
      const L = el.getTotalLength();
      if (isFinite(L) && L > 0) {
        const n = Math.max(8, Math.min(120, Math.ceil(L / 10)));
        for (let i = 0; i <= n; i++) { const p = el.getPointAtLength((L * i) / n); outline.push(tp(p.x, p.y)); }
      }
    } catch { outline = []; }
    let box = null;
    try {
      const b = el.getBBox();
      const c = [tp(b.x, b.y), tp(b.x + b.width, b.y), tp(b.x, b.y + b.height), tp(b.x + b.width, b.y + b.height)];
      const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
      box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    } catch { box = null; }
    if (!box && outline.length) {
      const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
      box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    }
    const cs = getComputedStyle(el), fill = cs.fill || "", filled = fill !== "none" && el.localName !== "line" && el.localName !== "polyline" && !!box && box.w > 0.5 && box.h > 0.5;
    const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    let hatchPts = [], spacing = 0;
    if (filled) {
      const pad = Math.min(24, 0.02 * Math.max(vb.w, vb.h));
      // Hatch only the visible part of the box (some shapes reach far outside the canvas).
      const x0 = Math.max(vb.x - pad, box.x - pad), y0 = Math.max(vb.y - pad, box.y - pad), x1 = Math.min(vb.x + vb.w + pad, box.x + box.w + pad), y1 = Math.min(vb.y + vb.h + pad, box.y + box.h + pad);
      const bx = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
      spacing = PC().spacingFor(bx);
      hatchPts = PC().hatch(bx, spacing);
    }
    const small = box ? Math.min(box.w, box.h) : 0;
    const band = filled ? Math.max(4, Math.min(28, small / 5)) : Math.max(10, 18 * Math.min(2, scale));
    const color = /^rgb/.test(fill) ? fill : "#f2f2f2";
    return { outline, oc: PC().cumulative(outline), hatch: hatchPts, hc: PC().cumulative(hatchPts), spacing, band, color };
  }

  function brush() {
    const d = document.createElement("div"); d.className = "pt-cur";
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("width", "34"); s.setAttribute("height", "34"); s.setAttribute("viewBox", "0 0 34 34");
    const mk = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); s.appendChild(e); return e; };
    mk("line", { x1: "13", y1: "21", x2: "31", y2: "3", stroke: "#111", "stroke-width": "6", "stroke-linecap": "round" });
    mk("line", { x1: "13", y1: "21", x2: "31", y2: "3", stroke: "#8a5a35", "stroke-width": "4", "stroke-linecap": "round" });
    mk("line", { x1: "9.5", y1: "24.5", x2: "14.5", y2: "19.5", stroke: "#111", "stroke-width": "6.5", "stroke-linecap": "round" });
    mk("line", { x1: "9.5", y1: "24.5", x2: "14.5", y2: "19.5", stroke: "#cfd3da", "stroke-width": "4.5", "stroke-linecap": "round" });
    const tip = mk("path", { d: "M1 33 C2 27.5 5 23.5 9 22.5 L11.5 25 C10.5 29 6.5 32 1 33 Z", stroke: "#111", "stroke-width": "1.2", "stroke-linejoin": "round" });
    d.appendChild(s);
    return { el: d, tip };
  }

  class Painter {
    /**
     * host: element the painting fills (made position:relative). log: recorded events [{t, c}].
     * opt.end: stream time by which painting must be complete. opt.scale: stream seconds per screen second.
     */
    constructor(host, log, opt = {}) {
      this.host = host; host.style.position = "relative";
      const idx = PC().streamIndex(log);
      this.text = idx.text;
      this.end = opt.end != null ? opt.end : idx.last;
      this.spans = SC().drawableSpans(this.text);
      this.geo = []; this.vb = { x: 0, y: 0, w: 1024, h: 1024 };
      const copy = safeSvg(this.text);
      if (copy) {
        const hid = document.createElement("div"); hid.className = "pt-hid";
        copy.setAttribute("width", "1024"); copy.setAttribute("height", "1024");
        hid.appendChild(copy); host.appendChild(hid);
        this.vb = viewBoxOf(copy);
        const els = [...copy.querySelectorAll(SHAPES)].filter((el) => !hiddenAncestor(el, copy));
        const n = Math.min(els.length, this.spans.length);
        for (let k = 0; k < n; k++) this.geo.push(measure(els[k], copy, this.vb));
        hid.remove();
      }
      this.spans = this.spans.slice(0, this.geo.length);
      const items = [];
      let last = null;
      for (let k = 0; k < this.geo.length; k++) {
        const g = this.geo[k], first = g.outline[0] || g.hatch[0] || last || [this.vb.x + this.vb.w / 2, this.vb.y + this.vb.h / 2];
        items.push({ arrive: idx.arrival(this.spans[k].end), outlineLen: g.oc.length ? g.oc[g.oc.length - 1] : 0, fillLen: g.hc.length ? g.hc[g.hc.length - 1] : 0,
          travel: last ? Math.hypot(first[0] - last[0], first[1] - last[1]) : 0 });
        g.from = last || first; g.to = first;
        last = g.hatch.length ? g.hatch[g.hatch.length - 1] : g.outline.length ? g.outline[g.outline.length - 1] : first;
        g.last = last;
      }
      this.plan = PC().schedule(items, { end: this.end, scale: opt.scale || 1 });
      this.canvas = document.createElement("canvas"); this.canvas.className = "pt-canvas";
      const b = brush(); this.cursor = b.el; this.tip = b.tip;
      host.append(this.canvas, this.cursor);
      this.cache = new Map(); this.ready = new Map(); this.shown = null; this.size = null;
    }

    /** Stream prefix that ends with element k-1 (k = number of finished elements); the whole stream for k = n. */
    prefix(k) {
      const n = this.spans.length;
      if (k >= n) return SC().closeSvg(this.text);
      if (k <= 0) return null;
      return SC().closeSvg(this.text.slice(0, this.spans[k - 1].end));
    }

    layout() {
      const r = this.host.getBoundingClientRect(), dpr = Math.min(2, root.devicePixelRatio || 1);
      const W = Math.max(2, Math.round(r.width * dpr)), H = Math.max(2, Math.round(r.height * dpr));
      if (this.size && this.size.W === W && this.size.H === H) return this.size;
      const sc = Math.min(W / this.vb.w, H / this.vb.h), ox = (W - this.vb.w * sc) / 2, oy = (H - this.vb.h * sc) / 2;
      this.size = { W, H, sc, ox, oy, dpr, cw: r.width, ch: r.height };
      this.canvas.width = W; this.canvas.height = H;
      this.mask = document.createElement("canvas"); this.mask.width = W; this.mask.height = H;
      this.layer = document.createElement("canvas"); this.layer.width = W; this.layer.height = H;
      this.cache.clear(); this.ready.clear(); this.shown = null;
      return this.size;
    }

    /** Raster of prefix(k) at canvas size, cached. Resolves to a canvas, or null when there is nothing to show. */
    raster(k) {
      if (this.cache.has(k)) return this.cache.get(k);
      const svg = this.prefix(k), z = this.size;
      const p = !svg ? Promise.resolve(null) : new Promise((res) => {
        const u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })), im = new Image();
        im.onload = () => {
          const c = document.createElement("canvas"); c.width = z.W; c.height = z.H;
          try { c.getContext("2d").drawImage(im, z.ox, z.oy, this.vb.w * z.sc, this.vb.h * z.sc); } catch { /* broken prefix */ }
          URL.revokeObjectURL(u); res(c);
        };
        im.onerror = () => { URL.revokeObjectURL(u); res(null); };
        im.src = u;
      });
      p.then((c) => { if (this.cache.get(k) === p) this.ready.set(k, c); });
      this.cache.set(k, p);
      return p;
    }

    prune(k) {
      for (const key of [...this.cache.keys()]) if ((key < k - 1 || key > k + 6) && !(this.shown && this.shown.k === key)) { this.cache.delete(key); this.ready.delete(key); }
    }

    trail(ctx, pts, cum, l, width) {
      if (pts.length < 2 || l <= 0) return;
      const z = this.size, P = PC(), e = P.pointAt(pts, cum, l);
      ctx.lineWidth = Math.max(1, width * z.sc); ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath(); ctx.moveTo(pts[0][0] * z.sc + z.ox, pts[0][1] * z.sc + z.oy);
      for (let i = 1; i < e.i; i++) ctx.lineTo(pts[i][0] * z.sc + z.ox, pts[i][1] * z.sc + z.oy);
      ctx.lineTo(e.x * z.sc + z.ox, e.y * z.sc + z.oy); ctx.stroke();
    }

    /** Draw the state at stream time t with whatever rasters are ready; returns the keys it needed. */
    render(t) {
      const z = this.layout(), L = PC().locate(this.plan, t), n = this.spans.length;
      const a = L.phase === "end" ? n : L.done, b = L.cur >= 0 ? L.cur + 1 : null;
      for (let k = a; k <= Math.min(n, a + 4); k++) this.raster(k);
      this.prune(a);
      if (this.ready.has(a)) this.shown = { k: a, c: this.ready.get(a) };
      const ctx = this.canvas.getContext("2d");
      ctx.clearRect(0, 0, z.W, z.H);
      if (this.shown && this.shown.c && this.shown.k <= a) ctx.drawImage(this.shown.c, 0, 0);
      const g = L.cur >= 0 ? this.geo[L.cur] : null;
      if (g && L.phase !== "travel" && this.ready.get(b)) {
        const m = this.mask.getContext("2d");
        m.clearRect(0, 0, z.W, z.H); m.strokeStyle = "#fff";
        const oLen = g.oc.length ? g.oc[g.oc.length - 1] : 0, hLen = g.hc.length ? g.hc[g.hc.length - 1] : 0;
        this.trail(m, g.outline, g.oc, L.phase === "outline" ? oLen * L.p : oLen, g.band);
        if (L.phase === "fill") this.trail(m, g.hatch, g.hc, hLen * L.p, g.spacing * 1.45);
        const y = this.layer.getContext("2d");
        y.globalCompositeOperation = "source-over"; y.clearRect(0, 0, z.W, z.H);
        y.drawImage(this.ready.get(b), 0, 0);
        y.globalCompositeOperation = "destination-in"; y.drawImage(this.mask, 0, 0);
        y.globalCompositeOperation = "source-over";
        ctx.drawImage(this.layer, 0, 0);
      }
      this.place(L, g);
      return b === null ? [a] : [a, b];
    }

    /** Move the brush: along the travel line, the outline or the hatch; hidden before the first and after the last element. */
    place(L, g) {
      const z = this.size, P = PC();
      let pt = null;
      if (g) {
        if (L.phase === "travel") { const e = L.p < 0.5 ? 2 * L.p * L.p : 1 - Math.pow(-2 * L.p + 2, 2) / 2; pt = [g.from[0] + (g.to[0] - g.from[0]) * e, g.from[1] + (g.to[1] - g.from[1]) * e]; }
        else if (L.phase === "outline") { const q = P.pointAt(g.outline, g.oc, (g.oc[g.oc.length - 1] || 0) * L.p); pt = g.outline.length ? [q.x, q.y] : g.to; }
        else { const q = P.pointAt(g.hatch, g.hc, (g.hc[g.hc.length - 1] || 0) * L.p); pt = g.hatch.length ? [q.x, q.y] : g.last; }
        this.tip.setAttribute("fill", g.color);
      } else if (L.phase === "idle" && L.done > 0) pt = this.geo[L.done - 1].last;
      const on = !!pt && L.phase !== "end";
      this.cursor.classList.toggle("on", on);
      if (pt) this.cursor.style.transform = "translate(" + ((pt[0] * z.sc + z.ox) / z.dpr - 1).toFixed(1) + "px," + ((pt[1] * z.sc + z.oy) / z.dpr - 33).toFixed(1) + "px)";
    }

    /** Render stream time t once every raster it needs has been decoded (stills and frame-by-frame recording). */
    async frame(t) {
      this.layout();
      let need = this.render(t);
      await Promise.all(need.map((k) => this.raster(k)));
      need = this.render(t);
      await Promise.all(need.map((k) => this.raster(k)));
      this.render(t);
    }
  }

  const CSS = [
    ".pt-hid{position:absolute;left:0;top:0;width:1024px;height:1024px;overflow:hidden;visibility:hidden;pointer-events:none}",
    ".pt-canvas{position:absolute;left:0;top:0;width:100%;height:100%;display:block}",
    ".pt-cur{position:absolute;left:0;top:0;width:34px;height:34px;opacity:0;pointer-events:none;z-index:3;transition:opacity .25s;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}",
    ".pt-cur.on{opacity:1}",
  ].join("\n");
  const st = document.createElement("style"); st.textContent = CSS; (document.head || document.documentElement).appendChild(st);
  Painter.brush = brush; // shared with jsc-painter.js
  root.Painter = Painter;
})(typeof self !== "undefined" ? self : this);
