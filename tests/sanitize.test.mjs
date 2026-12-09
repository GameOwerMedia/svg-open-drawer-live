import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { root, skill, SVG } from "./helpers.mjs";

const { sanitizeSvg, closeSvg, countShapes } = createRequire(import.meta.url)(path.join(skill, "assets", "svg-core.js"));

// Everything below is what the overlay must never import into the live page.
const BOOBY_TRAP = [
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" id="art" class="x" style="position:fixed;fill:#f00;opacity:.5;background:url(https://example.com/a.png)">',
  '<style>@import url(https://example.com/evil.css); body{display:none} #l1{display:none}</style>',
  '<script>alert(2)<\/script>',
  '<foreignObject><iframe src="https://example.com"></iframe><div onclick="alert(3)">x</div></foreignObject>',
  '<image href="https://example.com/track.gif" xlink:href="https://example.com/t2.gif"/>',
  '<a href="javascript:alert(4)"><rect id="t" width="5" height="5"/></a>',
  '<animate attributeName="href" values="javascript:alert(5)"/><set attributeName="onclick" to="alert(6)"/>',
  '<use href="https://example.com/x.svg#a"/>',
  '<text x="1" y="2">hello</text>',
  '<defs><linearGradient id="g1"><stop offset="0" stop-color="#fff" style="stop-opacity:.3"/></linearGradient><filter id="f1"><feGaussianBlur stdDeviation="4"/><feImage href="https://example.com/i.png"/></filter></defs>',
  '<g id="l1" filter="url(#f1)" clip-path="url(#c)" mask="url(#m)" transform="translate(2 3)">',
  '<path id="p" d="M0 0 L10 10" fill="url(#g1)" onmouseover="alert(7)" stroke="url(https://example.com/s)"/>',
  '<circle cx="5" cy="5" r="3" fill="url(https://example.com/paint)" style="fill: #00ff00 !important; behavior:url(x.htc)"/>',
  '<rect x="1" y="1" width="2" height="2" fill="&#106;avascript:alert(8)"/>',
  '<ellipse cx="1" cy="1" rx="2" ry="3" fill="red" xmlns:x="http://example.com" x:foo="1"/>',
  '</g></svg>',
].join("");

test("sanitizeSvg returns null before an <svg> start tag has arrived", () => {
  assert.equal(sanitizeSvg(""), null);
  assert.equal(sanitizeSvg("Here is your drawing:"), null);
  assert.equal(sanitizeSvg("<sv"), null);
});

test("sanitizeSvg keeps a plain drawing's shapes and paint, adds the namespace and drops nothing it needs", () => {
  const out = sanitizeSvg(SVG);
  assert.match(out, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1024 1024">/);
  assert.equal(countShapes(out), countShapes(SVG));
  assert.match(out, /<circle cx="512" cy="512" r="200" fill="#c22"\/>/);
});

test("sanitizeSvg removes scripts, styles, event handlers, links, ids, classes and external references", () => {
  const out = sanitizeSvg(BOOBY_TRAP);
  assert.ok(out && out.endsWith("</svg>"));
  for (const bad of [/<script/i, /<style/i, /<foreignObject/i, /<iframe/i, /<image/i, /<use\b/i, /<text\b/i, /<a[\s>]/i, /<animate/i, /<set\b/i, /<feImage/i,
    /\son\w+\s*=/i, /javascript:/i, /\bhref\b/i, /\bid\s*=/i, /\bclass\s*=/i, /\bstyle\s*=/i, /\bfilter\s*=/i, /\bmask\s*=/i, /clip-path/i, /@import/i,
    /https?:\/\/(?!www\.w3\.org\/2000\/svg)/i, /&/, /x:foo/i, /alert/i, /example\.com/i, /behavior/i]) {
    assert.ok(!bad.test(out), `output still matches ${bad}: ${out}`);
  }
  // The same-document gradient reference and the legitimate geometry survive.
  assert.match(out, /<path d="M0 0 L10 10" fill="url\(#g1\)"\/>/);
  assert.match(out, /<circle cx="5" cy="5" r="3" fill="#00ff00"\/>/, "paint from a style attribute becomes an attribute, the unsafe fill is dropped");
  assert.match(out, /<svg [^>]*opacity="\.5"/, "safe style properties are kept");
  assert.match(out, /<feGaussianBlur stdDeviation="4"\/>/);
  assert.match(out, /<stop offset="0" stop-color="#fff" stop-opacity="\.3"\/>/);
  assert.match(out, /<g transform="translate\(2 3\)">/);
});

test("sanitizeSvg drops the whole subtree of a removed element, including shapes inside it", () => {
  const out = sanitizeSvg('<svg><foreignObject><svg><rect width="1" height="1"/></svg><circle r="9"/></foreignObject><rect width="2" height="2"/></svg>');
  assert.equal(out, '<svg xmlns="http://www.w3.org/2000/svg"><rect width="2" height="2"/></svg>');
});

test("sanitizeSvg output is balanced for every prefix of a stream that closeSvg accepts", () => {
  const count = (s, re) => (s.match(re) || []).length;
  for (let n = 5; n <= BOOBY_TRAP.length; n++) {
    const closed = closeSvg(BOOBY_TRAP.slice(0, n));
    if (!closed) continue;
    const out = sanitizeSvg(closed);
    if (out === null) continue;
    const opens = count(out, /<[a-zA-Z][\w:-]*(?:[^>]*?)(?<!\/)>/g), closes = count(out, /<\/[a-zA-Z]+>/g);
    assert.equal(opens, closes, `unbalanced at prefix ${n}: ${out}`);
    assert.ok(!/<script|<style|onload|javascript:/i.test(out));
  }
});

test("sanitizeSvg keeps every shape of the recorded example drawings and leaves nothing active in them", () => {
  const examples = path.join(root, "examples");
  let files = 0;
  for (const dir of fs.readdirSync(examples)) {
    for (const f of fs.readdirSync(path.join(examples, dir)).filter((x) => x.endsWith(".svg"))) {
      const src = fs.readFileSync(path.join(examples, dir, f), "utf8"), out = sanitizeSvg(src);
      assert.ok(out, f);
      assert.equal(countShapes(out), countShapes(src), `${dir}/${f}: shapes lost`);
      assert.ok(!/<script|<style|<foreignObject|\bon\w+=|javascript:|\bhref=|https?:\/\/(?!www\.w3\.org)/i.test(out), `${dir}/${f}: active content left`);
      files++;
    }
  }
  assert.ok(files >= 12, `expected at least 12 example drawings, found ${files}`);
});

test("the viewer pages load svg-core.js and paint-core.js before painter.js, and the cursor only parses sanitised markup", () => {
  const painter = fs.readFileSync(path.join(skill, "assets", "painter.js"), "utf8");
  assert.match(painter, /SvgCore\.sanitizeSvg\(text\)/);
  assert.ok(painter.indexOf("sanitizeSvg") < painter.indexOf("parseFromString"), "sanitise first, parse second");
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(painter), "painter.js builds its DOM without HTML strings");
  for (const page of ["player.html", "grid.html"]) {
    const html = fs.readFileSync(path.join(skill, "assets", page), "utf8");
    const core = html.indexOf("src=\"svg-core.js\""), paint = html.indexOf("src=\"paint-core.js\""), cursor = html.indexOf("src=\"painter.js\"");
    assert.ok(core >= 0 && core < paint && paint < cursor, page);
  }
  // Pages must load their scripts and data by relative paths so they also work from a static host (GitHub Pages).
  for (const page of ["player.html", "grid.html"]) {
    const html = fs.readFileSync(path.join(skill, "assets", page), "utf8");
    assert.ok(!/(?:src=|fetch\()["`]\/[a-z]/.test(html), page + " uses a root-absolute path");
    assert.ok(html.includes("const RUNS = "), page + " has a runs folder");
  }
});
