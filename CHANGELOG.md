# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]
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
