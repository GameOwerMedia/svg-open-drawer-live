/* Shared by the Node scripts and the browser pages (UMD, no dependencies). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SvgCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** First complete <svg ...>...</svg> inside a model reply, or null. Tolerates markdown fences. */
  function extractSvg(text) {
    const m = String(text).match(/<svg[\s\S]*<\/svg>/i);
    return m ? m[0] : null;
  }

  /**
   * Turn the PREFIX of a streamed SVG document into something a renderer accepts:
   * cut at the last ">" (drops a half-written tag) and close every element still open.
   * Returns null while no <svg> start tag has arrived.
   */
  function closeSvg(text) {
    const i = String(text).indexOf("<svg");
    if (i < 0) return null;
    let s = text.slice(i);
    const last = s.lastIndexOf(">");
    if (last < 0) return null;
    s = s.slice(0, last + 1);
    const stack = [];
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
    let m;
    while ((m = re.exec(s))) {
      if (m[0].startsWith("<!--")) continue;
      const close = m[1], name = m[2], selfClosing = m[4];
      if (selfClosing) continue;
      if (close) {
        const k = stack.lastIndexOf(name);
        if (k >= 0) stack.length = k;
      } else stack.push(name);
    }
    return s + stack.reverse().map((n) => `</${n}>`).join("");
  }

  /** Character index of the first drawable shape outside <defs>, or -1 (used to skip the long definitions preamble). */
  function firstShapeIndex(text) {
    const re = /<(\/?)(defs|path|circle|ellipse|rect|polygon|polyline|line)\b/g;
    let inDefs = false, m;
    while ((m = re.exec(text))) {
      if (m[2] === "defs") inDefs = !m[1];
      else if (!inDefs && !m[1]) return m.index;
    }
    return -1;
  }

  /** Count drawable shapes in an SVG string (rough progress indicator). */
  function countShapes(svg) {
    return (String(svg).match(/<(path|circle|ellipse|rect|polygon|polyline|line)\b/g) || []).length;
  }

  // Elements and attributes the decorative overlay needs to read geometry. Everything else is dropped.
  const KEEP_ELEMENTS = ["svg", "g", "defs", "clipPath", "mask", "pattern", "symbol", "marker", "filter", "linearGradient", "radialGradient",
    "stop", "path", "circle", "ellipse", "rect", "polygon", "polyline", "line", "feTurbulence", "feGaussianBlur"];
  const KEEP_ATTRIBUTES = ["viewBox", "preserveAspectRatio", "width", "height", "transform", "d", "points", "cx", "cy", "r", "rx", "ry", "x", "y",
    "x1", "y1", "x2", "y2", "fx", "fy", "fill", "fill-opacity", "opacity", "stop-color", "stop-opacity", "offset", "stdDeviation", "baseFrequency",
    "numOctaves", "gradientUnits", "gradientTransform"];
  const STYLE_PROPS = ["fill", "fill-opacity", "opacity", "stop-color", "stop-opacity"];
  const ELEMENT_MAP = new Map(KEEP_ELEMENTS.map((n) => [n.toLowerCase(), n]));
  const ATTRIBUTE_MAP = new Map(KEEP_ATTRIBUTES.map((n) => [n.toLowerCase(), n]));

  /** True when an attribute value cannot load anything or carry markup: no entities, no quotes, only same-document url(#id). */
  function safeValue(v) {
    if (/[<>&"\\]|javascript:|data:|@import|expression\(/i.test(v)) return false;
    const urls = v.match(/url\([^)]*\)/gi) || [];
    if (urls.some((u) => !/^url\(\s*'?#[\w.:-]*'?\s*\)$/i.test(u))) return false;
    return !/url\(/i.test(v.replace(/url\([^)]*\)/gi, ""));
  }

  /**
   * Rebuild model-written SVG from an allow-list so it is safe to import into a live page.
   * Kept: drawable shapes, groups, gradients and the two filter primitives the overlay reads, with geometry and paint
   * attributes only. Dropped with their whole subtree: script, style, foreignObject, image, use, text, animation, links
   * and every element not listed. Dropped attributes: ids, classes, event handlers, hrefs, filters, masks, clip paths,
   * and any value containing markup, an entity, "javascript:", "data:", "@import" or an url() that is not "#fragment".
   * A style attribute is reduced to the paint properties above. Returns null before an <svg> start tag has arrived.
   */
  function sanitizeSvg(text) {
    const s = String(text);
    const start = s.search(/<svg[\s>/]/i);
    if (start < 0) return null;
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
    re.lastIndex = start;
    const out = [], stack = [];
    let skip = 0, m;
    while ((m = re.exec(s))) {
      if (m[2] === undefined) continue;
      const closing = m[1] === "/", selfClosing = m[4] === "/", name = ELEMENT_MAP.get(m[2].toLowerCase());
      if (skip > 0) {
        if (!selfClosing) skip += closing ? -1 : 1;
        continue;
      }
      if (closing) {
        const k = name ? stack.lastIndexOf(name) : -1;
        if (k < 0) continue;
        while (stack.length > k) out.push("</" + stack.pop() + ">");
        if (!stack.length) break;
        continue;
      }
      if (!name) { if (!selfClosing) skip = 1; continue; }
      const attrs = new Map(), styleAttr = [];
      const ar = /([^\s=/"'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let a;
      while ((a = ar.exec(m[3]))) {
        const key = a[1].toLowerCase(), value = a[2] !== undefined ? a[2] : a[3];
        if (key === "style") { styleAttr.push(value); continue; }
        const canon = ATTRIBUTE_MAP.get(key);
        if (canon && safeValue(value) && !attrs.has(canon)) attrs.set(canon, value.trim());
      }
      for (const css of styleAttr) {
        for (const decl of css.split(";")) {
          const i = decl.indexOf(":");
          if (i < 0) continue;
          const prop = decl.slice(0, i).trim().toLowerCase(), value = decl.slice(i + 1).replace(/!important\s*$/i, "").trim();
          if (STYLE_PROPS.includes(prop) && !attrs.has(prop) && safeValue(value)) attrs.set(prop, value);
        }
      }
      let tag = "<" + name;
      if (name === "svg" && !stack.length) tag += ' xmlns="http://www.w3.org/2000/svg"';
      for (const [k, v] of attrs) tag += " " + k + '="' + v + '"';
      if (selfClosing) out.push(tag + "/>");
      else { out.push(tag + ">"); stack.push(name); }
      if (selfClosing && name === "svg" && !stack.length) break;
    }
    while (stack.length) out.push("</" + stack.pop() + ">");
    return out.length ? out.join("") : null;
  }

  return { extractSvg, closeSvg, countShapes, firstShapeIndex, sanitizeSvg };
});
