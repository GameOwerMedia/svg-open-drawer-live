import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { skill, SVG } from "./helpers.mjs";

const { closeSvg, extractSvg, countShapes, firstShapeIndex } = createRequire(import.meta.url)(path.join(skill, "assets", "svg-core.js"));

test("closeSvg returns null before an <svg> start tag arrives", () => {
  assert.equal(closeSvg(""), null);
  assert.equal(closeSvg("Here is your drawing:"), null);
  assert.equal(closeSvg("<sv"), null);
});

test("closeSvg drops a half-written tag and closes open elements", () => {
  const out = closeSvg('<svg viewBox="0 0 10 10"><g id="a"><circle cx="1" cy="1" r="1"/><path d="M0 0 L5');
  assert.equal(out, '<svg viewBox="0 0 10 10"><g id="a"><circle cx="1" cy="1" r="1"/></g></svg>');
});

test("closeSvg leaves a complete document unchanged", () => {
  assert.equal(closeSvg(SVG), SVG);
});

test("closeSvg ignores fences and prose before the document", () => {
  assert.equal(closeSvg("```svg\n" + SVG), SVG);
});

test("closeSvg handles > inside attribute values and comments", () => {
  const out = closeSvg('<svg><!-- a > b --><text data-x="1>2">hi</text><g>');
  assert.equal(out, '<svg><!-- a > b --><text data-x="1>2">hi</text><g></g></svg>');
});

test("closeSvg result is parseable as XML at every prefix length", () => {
  // Every prefix that closeSvg accepts must close to balanced tags: count opens and closes.
  const doc = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><g><path d="M0 0"/><g><rect/></g></g></svg>';
  for (let n = 5; n <= doc.length; n++) {
    const out = closeSvg(doc.slice(0, n));
    if (!out) continue;
    const opens = (out.match(/<[a-zA-Z][\w:-]*(?:[^>]*?)(?<!\/)>/g) || []).length;
    const closes = (out.match(/<\/[a-zA-Z]+>/g) || []).length;
    assert.equal(opens, closes, `unbalanced at prefix ${n}: ${out}`);
  }
});

test("extractSvg finds the document inside fences and rejects an unfinished one", () => {
  assert.equal(extractSvg("```xml\n" + SVG + "\n```"), SVG);
  assert.equal(extractSvg("<svg><g>"), null);
});

test("countShapes counts drawable elements only", () => {
  assert.equal(countShapes('<svg><g><path d=""/><circle/><rect/><text>x</text></g></svg>'), 3);
});

test("firstShapeIndex skips shapes inside <defs> and finds the first painted shape", () => {
  const doc = '<svg><defs><linearGradient id="a"/><path id="tpl" d="M0 0"/></defs><g><rect width="9"/></g></svg>';
  assert.equal(firstShapeIndex(doc), doc.indexOf("<rect"));
  assert.equal(firstShapeIndex("<svg><defs><filter id=\"f\"/></defs>"), -1);
  assert.equal(firstShapeIndex('<svg><circle r="1"/></svg>'), 5);
});
