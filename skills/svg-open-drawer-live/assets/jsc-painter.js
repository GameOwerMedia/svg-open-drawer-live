/*
 * Replay of a JSC stream ("JavaScript Splatted Canvas", see jsc-core.js) for player.html and grid.html.
 * The stream is parsed as data (JscCore.parsePartial): nothing the model wrote is executed or inserted as markup.
 * With the cursor on, one brush paints op after op in stream order and never before the op's closing brace arrived:
 * a splat grows from its centre while the brush spirals out to its rim; a rectangle or path gets its outline traced,
 * then its fill fades in while the brush hatches across it. Timing uses PaintCore.schedule, like the SVG painter.
 * Without the cursor every op appears as soon as it has arrived.
 * Interface matches Painter: new JscPainter(host, log, {end, scale, cursor}), render(t), async frame(t).
 */
(function (root) {
  "use strict";
  const PC = () => root.PaintCore, JC = () => root.JscCore;

  class JscPainter {
    constructor(host, log, opt = {}) {
      this.host = host; host.style.position = "relative";
      const idx = PC().streamIndex(log);
      this.idx = idx;
      this.cursorOn = opt.cursor !== false;
      this.end = opt.end != null ? opt.end : idx.last;
      const p = JC().parsePartial(idx.text);
      this.doc = { jsc: 1, w: p.w || 512, h: p.h || 512, bg: p.bg, ops: p.ops };
      this.arrive = p.ends.map((e) => idx.arrival(e));
      const unit = 1024 / Math.max(this.doc.w, this.doc.h); // PaintCore speeds are tuned for a 1024 wide drawing
      this.geo = p.ops.map((op) => JC().geometry(op));
      const items = [];
      let last = null;
      for (let k = 0; k < this.geo.length; k++) {
        const g = this.geo[k], first = g.pts[0] || g.center;
        items.push({ arrive: this.arrive[k], outlineLen: g.outlineLen * unit, fillLen: g.fillLen * unit, travel: last ? Math.hypot(first[0] - last[0], first[1] - last[1]) * unit : 0 });
        g.from = last || first; g.to = first;
        g.oc = PC().cumulative(g.pts);
        last = g.pts[g.pts.length - 1] || first;
        g.last = last;
      }
      this.plan = PC().schedule(items, { end: this.end, scale: opt.scale || 1 });
      this.canvas = document.createElement("canvas"); this.canvas.className = "pt-canvas";
      host.append(this.canvas);
      if (this.cursorOn && root.Painter && root.Painter.brush) { const b = root.Painter.brush(); this.cursor = b.el; this.tip = b.tip; host.append(this.cursor); }
      this.size = null; this.baked = null; this.bakedN = 0;
    }

    layout() {
      const r = this.host.getBoundingClientRect(), dpr = Math.min(2, root.devicePixelRatio || 1);
      const W = Math.max(2, Math.round(r.width * dpr)), H = Math.max(2, Math.round(r.height * dpr));
      if (this.size && this.size.W === W && this.size.H === H) return this.size;
      const sc = Math.min(W / this.doc.w, H / this.doc.h), ox = (W - this.doc.w * sc) / 2, oy = (H - this.doc.h * sc) / 2;
      this.size = { W, H, sc, ox, oy, dpr };
      this.canvas.width = W; this.canvas.height = H;
      this.ctx = JC().context2d(this.canvas);
      // Offscreen bake of finished ops (OffscreenCanvas when available, otherwise a detached canvas).
      this.baked = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
      this.bctx = this.baked.getContext("2d");
      this.feat = JC().features(this.bctx);
      this.bakedN = -1;
      return this.size;
    }

    toDoc(ctx) { const z = this.size; ctx.setTransform(z.sc, 0, 0, z.sc, z.ox, z.oy); }

    bake(n) {
      const c = this.bctx;
      if (n < this.bakedN || this.bakedN < 0) {
        c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.size.W, this.size.H);
        this.toDoc(c);
        c.save(); c.beginPath(); c.rect(0, 0, this.doc.w, this.doc.h); c.clip();
        JC().render(c, this.doc, 0, 0, this.feat);
        c.restore();
        this.bakedN = 0;
      }
      if (n > this.bakedN) {
        this.toDoc(c);
        c.save(); c.beginPath(); c.rect(0, 0, this.doc.w, this.doc.h); c.clip();
        for (let i = this.bakedN; i < n; i++) JC().drawOp(c, this.doc.ops[i], null, this.feat);
        c.restore();
        this.bakedN = n;
      }
    }

    render(t) {
      const z = this.layout(), ctx = this.ctx, n = this.doc.ops.length;
      let L;
      if (this.cursorOn) L = PC().locate(this.plan, t);
      else { let k = 0; while (k < n && this.arrive[k] <= t) k++; L = { done: k, cur: -1, phase: k >= n ? "end" : "idle", p: 0 }; }
      this.bake(L.done);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, z.W, z.H);
      ctx.drawImage(this.baked, 0, 0);
      const g = L.cur >= 0 ? this.geo[L.cur] : null;
      if (g && L.phase !== "travel") {
        const op = this.doc.ops[L.cur];
        this.toDoc(ctx);
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, this.doc.w, this.doc.h); ctx.clip();
        if (op.o === "e") JC().drawOp(ctx, op, { alpha: L.p, grow: 0.25 + 0.75 * L.p }, this.feat);
        else if (L.phase === "outline") {
          const q = PC().pointAt(g.pts, g.oc, (g.oc[g.oc.length - 1] || 0) * L.p);
          ctx.beginPath(); ctx.moveTo(g.pts[0][0], g.pts[0][1]);
          for (let i = 1; i < q.i; i++) ctx.lineTo(g.pts[i][0], g.pts[i][1]);
          ctx.lineTo(q.x, q.y);
          const c = op.c || op.s || (op.g ? op.g.s[0][1] : [128, 128, 128, 1]);
          ctx.strokeStyle = "rgba(" + c[0] + "," + c[1] + "," + c[2] + ",0.9)"; ctx.lineWidth = Math.max(1, 2 / z.sc) * 1.5; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke();
        } else JC().drawOp(ctx, op, { alpha: L.p }, this.feat);
        ctx.restore();
      }
      if (this.cursor) this.place(L, g);
      return [];
    }

    place(L, g) {
      const z = this.size;
      let pt = null;
      if (g) {
        if (L.phase === "travel") { const e = L.p < 0.5 ? 2 * L.p * L.p : 1 - Math.pow(-2 * L.p + 2, 2) / 2; pt = [g.from[0] + (g.to[0] - g.from[0]) * e, g.from[1] + (g.to[1] - g.from[1]) * e]; }
        else if (L.phase === "outline") { const q = PC().pointAt(g.pts, g.oc, (g.oc[g.oc.length - 1] || 0) * L.p); pt = [q.x, q.y]; }
        else {
          if (!g.hatch) { g.hatch = PC().hatch(g.box, PC().spacingFor(g.box)); g.hc = PC().cumulative(g.hatch); }
          const q = PC().pointAt(g.hatch, g.hc, (g.hc[g.hc.length - 1] || 0) * L.p); pt = g.hatch.length ? [q.x, q.y] : g.last;
        }
        const op = this.doc.ops[L.cur], c = op.c || op.s || (op.g ? op.g.s[0][1] : null);
        this.tip.setAttribute("fill", c ? "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")" : "#f2f2f2");
      } else if (L.phase === "idle" && L.done > 0) pt = this.geo[L.done - 1].last;
      const on = !!pt && L.phase !== "end";
      this.cursor.classList.toggle("on", on);
      if (pt) this.cursor.style.transform = "translate(" + ((pt[0] * z.sc + z.ox) / z.dpr - 1).toFixed(1) + "px," + ((pt[1] * z.sc + z.oy) / z.dpr - 33).toFixed(1) + "px)";
    }

    async frame(t) {
      this.render(t);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }

    /** Number of ops visible at stream time t (for the status line). */
    count() { return this.bakedN < 0 ? 0 : this.bakedN; }
  }

  root.JscPainter = JscPainter;
})(typeof self !== "undefined" ? self : this);
