/*
 * Decorative "cursor and script" overlay for the viewer pages.
 *
 * For every shape that appears in the streamed SVG it (1) glides a pointer to that shape and
 * (2) types one line of Python-looking code derived from the shape's real attributes.
 * The script is NOT executed and did not produce the drawing: the model wrote the SVG, this layer only
 * dresses the replay as if a pointer were painting. Enabled with &cursor=1 on player.html and grid.html.
 */
(function (root) {
  "use strict";
  const SHAPES = "path,circle,ellipse,rect,polygon,polyline,line";
  const DEFS = "path,circle,ellipse,rect,polygon,polyline,line,linearGradient,radialGradient,filter";
  const CPS = 85; // typed characters per second

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  function highlight(t) {
    return esc(t)
      .replace(/(&quot;|")(.*?)(\1|$)/g, (m) => `<i class="s">${m}</i>`)
      .replace(/\b(from|import|as)\b/g, '<i class="k">$1</i>')
      .replace(/(canvas|Gradient|Filter|Canvas)(?=[.(])/g, '<i class="f">$1</i>')
      .replace(/(?<![\w#])(-?\d+(?:\.\d+)?)(?![\w;])/g, '<i class="n">$1</i>')
      .replace(/(#.*)$/, '<i class="c">$1</i>');
  }

  function rgb(hex) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return null;
    let h = m[1]; if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  function fillOf(el) {
    const style = el.getAttribute("style") || "";
    const m = /fill:\s*([^;]+)/.exec(style);
    return (el.getAttribute("fill") || (m && m[1]) || "").trim();
  }
  function role(el, fill, idx) {
    const tag = el.tagName.toLowerCase(), c = rgb(fill);
    if (idx === 0 && tag === "rect") return "background";
    if (!c) return tag === "circle" ? "dot" : "shape";
    const [r, g, b] = c, max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max < 60) return "shadow";
    if (max - min < 28) return max > 200 ? "highlight" : "mist";
    if (g >= r && g >= b) return "leaf";
    if (r >= g && r >= b) return g > 150 ? "stamen" : "petal";
    return "bokeh";
  }
  function pyLine(el, n, counters) {
    const tag = el.tagName.toLowerCase();
    if (tag === "lineargradient" || tag === "radialgradient") {
      const stops = el.querySelectorAll("stop").length;
      return `grad_${++counters.grad} = Gradient.${tag === "lineargradient" ? "linear" : "radial"}(stops=${stops || 4})`;
    }
    if (tag === "filter") return `fx_${++counters.fx} = Filter.${el.querySelector("feTurbulence") ? "noise" : "gaussian"}(std=${(el.querySelector("feGaussianBlur") || { getAttribute: () => 8 }).getAttribute("stdDeviation") || 8})`;
    const fill = fillOf(el), name = role(el, fill, n);
    counters[name] = (counters[name] || 0) + 1;
    const v = `${name}_${String(counters[name]).padStart(2, "0")}`;
    const op = el.getAttribute("opacity") || el.getAttribute("fill-opacity");
    const extra = (fill && !fill.startsWith("url") ? `, fill="${fill}"` : fill ? `, fill=${fill.replace(/url\(#?(.*?)\)/, "grad")}` : "") + (op ? `, opacity=${op}` : "");
    if (tag === "path") { const d = (el.getAttribute("d") || "").replace(/\s+/g, " ").trim(); return `${v} = canvas.path("${d.slice(0, 26)}${d.length > 26 ? "..." : ""}"${extra})`; }
    if (tag === "circle") return `${v} = canvas.circle(${num(el, "cx")}, ${num(el, "cy")}, r=${num(el, "r")}${extra})`;
    if (tag === "ellipse") return `${v} = canvas.ellipse(${num(el, "cx")}, ${num(el, "cy")}, ${num(el, "rx")}, ${num(el, "ry")}${extra})`;
    if (tag === "rect") return `${v} = canvas.rect(${num(el, "x")}, ${num(el, "y")}, ${num(el, "width")}, ${num(el, "height")}${extra})`;
    return `${v} = canvas.${tag}(...${extra})`;
  }
  function num(el, a) { const x = parseFloat(el.getAttribute(a)); return isNaN(x) ? 0 : Math.round(x * 10) / 10; }

  /**
   * Rebuild model-written SVG from an allow-list (SvgCore.sanitizeSvg: no style, script, links, ids or event handlers),
   * parse it as XML and strip anything that can still run code, before it touches this document.
   * The copy is used for geometry only; the picture itself is always shown through an isolated <img>.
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

  class Painter {
    /** host: a positioned element (position:relative) that already contains the <img> of the drawing. */
    constructor(host, opts = {}) {
      this.host = host; this.lines = []; this.seen = 0; this.counters = { grad: 0, fx: 0 }; this.shapeIndex = 0;
      this.maxLines = opts.maxLines || 6;
      host.style.position = "relative";
      this.hid = document.createElement("div"); this.hid.className = "pt-hid";
      this.cursor = document.createElement("div"); this.cursor.className = "pt-cur";
      this.cursor.innerHTML = '<span class="pt-ring"></span><svg width="22" height="28" viewBox="0 0 22 28"><path d="M2 1 L2 22 L7.5 17 L11.5 26 L15 24.5 L11 15.8 L18.5 15.8 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      this.code = document.createElement("pre"); this.code.className = "pt-code";
      host.append(this.hid, this.cursor, this.code);
      this.raf = null; this.tick = this.tick.bind(this);
      this.add("from drawing import Canvas, Gradient, Filter"); this.add("canvas = Canvas(1024, 1024)");
    }
    add(text) { this.lines.push({ text, born: performance.now(), shown: 0 }); if (this.lines.length > 400) this.lines.shift(); this.ensureTick(); }
    ensureTick() { if (!this.raf) this.raf = requestAnimationFrame(this.tick); }
    tick() {
      this.raf = null; const t = performance.now(); let busy = false;
      const vis = this.lines.slice(-this.maxLines);
      const html = vis.map((l, i) => {
        l.shown = this.instant ? l.text.length : Math.min(l.text.length, Math.floor(((t - l.born) / 1000) * CPS));
        if (l.shown < l.text.length) busy = true;
        const typing = i === vis.length - 1 && l.shown < l.text.length;
        return highlight(l.text.slice(0, l.shown)) + (i === vis.length - 1 ? `<i class="caret${typing ? " on" : ""}"></i>` : "");
      }).join("\n");
      this.code.innerHTML = html;
      if (busy) this.raf = requestAnimationFrame(this.tick);
    }
    /** svg: closed SVG text of the stream so far. final: show everything immediately (stills). */
    update(svg, final) {
      if (final) this.instant = true;
      if (!svg) return;
      const root = safeSvg(svg); if (!root) return;
      this.hid.replaceChildren(root);
      root.setAttribute("width", "100%"); root.setAttribute("height", "100%");
      const els = [...root.querySelectorAll(DEFS)];
      const fresh = els.slice(this.seen); this.seen = els.length;
      const hostBox = this.host.getBoundingClientRect(); let target = null;
      for (const el of fresh.slice(-8)) {
        const isShape = el.matches(SHAPES) && !el.closest("defs,clipPath,mask,filter,pattern,symbol,marker");
        this.add(pyLine(el, isShape ? this.shapeIndex : 1, this.counters));
        if (isShape) {
          this.shapeIndex++;
          const b = el.getBoundingClientRect();
          if (b.width + b.height > 0) target = { x: b.left + b.width / 2 - hostBox.left, y: b.top + b.height / 2 - hostBox.top, fill: fillOf(el) };
        }
      }
      if (target) {
        const art = this.host.querySelector("img"); const ab = art ? art.getBoundingClientRect() : hostBox;
        const x = Math.max(ab.left - hostBox.left + 8, Math.min(ab.right - hostBox.left - 8, target.x)), y = Math.max(8, Math.min(ab.bottom - hostBox.top - 8, target.y));
        this.cursor.style.transform = `translate(${x}px,${y}px)`; this.cursor.classList.add("on");
        const c = target.fill && target.fill.startsWith("#") ? target.fill : "#ffffff";
        this.cursor.style.setProperty("--ring", c);
        this.cursor.classList.remove("pulse"); void this.cursor.offsetWidth; this.cursor.classList.add("pulse");
      }
      if (final) this.tick();
    }
  }

  const CSS = `
.pt-hid{position:absolute;inset:0;visibility:hidden;pointer-events:none}
.pt-cur{opacity:0;position:absolute;left:0;top:0;width:0;height:0;transition:transform .22s cubic-bezier(.2,.7,.25,1);pointer-events:none;z-index:3;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
.pt-cur.on{opacity:1}
.pt-cur svg{position:absolute;left:0;top:0}
.pt-ring{position:absolute;left:-13px;top:-13px;width:26px;height:26px;border-radius:50%;border:2px solid var(--ring,#fff);opacity:0}
.pt-cur.pulse .pt-ring{animation:pt-pulse .5s ease-out}
@keyframes pt-pulse{0%{opacity:.95;transform:scale(.4)}100%{opacity:0;transform:scale(1.6)}}
.pt-code{position:absolute;left:0;right:0;bottom:0;margin:0;padding:8px 12px;z-index:2;box-sizing:border-box;overflow:hidden;white-space:pre;
 font:12.5px/1.45 ui-monospace,SFMono-Regular,Consolas,Menlo,monospace;color:#d6dae3;background:linear-gradient(to top,rgba(10,11,14,.86),rgba(10,11,14,.55) 70%,rgba(10,11,14,0))}
.pt-code .k{color:#c58af9;font-style:normal}.pt-code .f{color:#6cb6ff;font-style:normal}.pt-code .s{color:#8fd694;font-style:normal}
.pt-code .n{color:#f0a868;font-style:normal}.pt-code .c{color:#7d8590;font-style:normal}
.pt-code .caret{display:inline-block;width:7px;height:1.05em;margin-left:1px;vertical-align:-2px;background:#d6dae3;opacity:.0}.pt-code .caret.on{opacity:.9}`;
  const st = document.createElement("style"); st.textContent = CSS; (document.head || document.documentElement).appendChild(st);
  root.Painter = Painter;
})(typeof self !== "undefined" ? self : this);
