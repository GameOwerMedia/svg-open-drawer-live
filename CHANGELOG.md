# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]
### Changed
- `cursor=1` is now a painting cursor instead of a decorative overlay. A brush traces each drawable element's outline (positions from `getPointAtLength`), then hatches across its bounding box for filled elements; the element is revealed only where the brush has passed, through a mask over rasters of the stream prefix, so gradients and filters look as the model wrote them. Elements are painted in document order, never before their tags arrived; budgets come from outline and hatch length and are compressed by one common factor when needed, so every panel still ends on time (on `grid.html` within `dur`, with a short painting tail). The typed Python-looking script was removed.
- The painted page contains only a canvas and the cursor icon; the sanitised copy used for measuring is removed after measuring, and `painter.js` builds its DOM without HTML strings.
- Contact points only to GitHub: issues, private vulnerability reporting and the maintainer's profile (`README.md`, `SECURITY.md`, `TRADEMARKS.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`).

### Added
- Image compression mode (experimental): `draw.mjs` and `batch.mjs` take `--image <jpg|png|webp>` and send it to a vision model (default briefs `references/image-svg.txt` and `image-jsc.txt`) for a faithful, compact reconstruction; the size of the image is read from its header (`scripts/image-info.mjs`).
- JSC, "JavaScript Splatted Canvas" (`--format jsc`): a declarative, versioned JSON format of soft elliptical splats, rectangles, paths and gradients. `assets/jsc-core.js` validates it against an allow-list with clamps and size limits and renders it with the Canvas 2D API (`filter`, blend modes, `OffscreenCanvas`, `display-p3` and `willReadFrequently` behind feature detection). No model-written code is executed. `assets/jsc-painter.js` replays JSC runs in `player.html` and `grid.html`, op by op, with or without the painting cursor. Tests in `tests/jsc-core.test.mjs`.
- `bench/bench.mjs` (`npm run bench`): a re-runnable benchmark per image and format with bytes, bits per pixel, savings, SSIM and PSNR (`bench/metrics.js`), optional LPIPS (`bench/lpips.py`), generation time, tokens and cost, render time in headless Firefox or Chromium, and labelled estimates of FLOPs, H100 and laptop-CPU energy and phone LTE energy (`bench/estimates.mjs`, sources in the README). Tests in `tests/bench.test.mjs`.
- Example benchmark run `bench/results/example-2026-12-10` (Grok 4.7, four inputs, both formats, 0.311 USD), its inputs in `bench/inputs/` with sources, and `assets/videos/jsc-painting.gif`.
- Live demo on GitHub Pages (<https://gameowermedia.github.io/svg-open-drawer-live/>): a static `index.html` plus `.nojekyll` that opens `player.html` and `grid.html` on the bundled example runs. The viewer pages now load scripts and data by relative paths (they work from any folder, not only from the root of the bundled server) and accept `runs=<relative folder>` to pick the folder with the `<tag>.log.jsonl` files; the page validates the value and still renders every drawing through `sanitizeSvg`.
- `assets/paint-core.js` (scheduling, ordering, length budgets, hatch geometry) and `SvgCore.drawableSpans`, which lists the painted elements with their position in the stream from the same pass as `sanitizeSvg`. Tests in `tests/paint-core.test.mjs`.
- `rec=1` and `window.__frame()` on both viewer pages for frame-by-frame recording.
- Grok 4.7 (`x-ai/grok-4.7`) runs for the rose grid, the single rose and the three 3D flowers, with its numbers in the README tables (0.247 USD for the five runs).
- Painting-cursor recordings: `roses-7-painting`, `flowers-3d-painting` and `rose-single-grok-4-7-painting` (GIF in the README, MP4 linked), and `assets/painting-cursor.png`.

### Removed
- `flowers-3d-cursor-overlay` (GIF and MP4) and `assets/cursor-mode.png`, which showed the old decorative overlay.

### Fixed
- `npm test` lists the test files explicitly instead of using the glob `tests/*.test.mjs`. On Windows with Node.js 20 the glob is not expanded, so the test runner looked for a file literally named `*.test.mjs` and CI failed on that one combination.

## [0.1.0] - 2026-12-09
### Added
- `draw.mjs`: streaming SVG drawing through an OpenAI-compatible endpoint with an incrementally written timestamped event log, cost metadata, a reasoning fallback ladder, a whole-run timeout (`--timeout-s`), wait-and-retry on HTTP 402/429 without advancing the reasoning ladder, tag validation and redaction of the key in all error text.
- `batch.mjs`: parallel comparison of several models with one table and total cost; refuses invalid tags.
- `serve.mjs`: loopback static server with path-traversal protection.
- `player.html` and `grid.html`: live replay, isolated per-panel images, equal-duration panels, still mode.
- `painter.js` and `SvgCore.sanitizeSvg`: optional decorative pointer and typed-script overlay that reads only an allow-list rebuild of the model's SVG.
- Three drawing briefs, recorded example runs (including an earlier single-model round), screen recordings in `assets/videos/`, banner and diagram.
- Apache License 2.0 (`LICENSE`, `NOTICE`) and a trademark notice (`TRADEMARKS.md`).
- 31 tests that run against a mock endpoint, covering the scripts, the server, `closeSvg` and the sanitiser. CI on Linux, Windows and macOS with Node.js 20, 22 and 24, read-only token permissions.
