<p align="center"><img src="assets/banner.svg" alt="SVG Open Drawer Live" width="100%"></p>

[![CI](https://github.com/GameOwerMedia/svg-open-drawer-live/actions/workflows/ci.yml/badge.svg)](https://github.com/GameOwerMedia/svg-open-drawer-live/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Claude Code skill](https://img.shields.io/badge/Claude%20Code-skill-6b4eff.svg)](skills/svg-open-drawer-live/SKILL.md)
[![Node.js 20+](https://img.shields.io/badge/node-%E2%89%A520-339933.svg)](package.json)

Watch a language model paint a picture as SVG code, layer by layer, and compare several models on the same subject.

![Six models, same rose, drawn side by side](assets/roses.png)

*Same prompt, six models, one sample each. Top row: GPT 6.2 Astra, Claude Fable 5.2, Claude Opus 5.5. Bottom row: Kimi K3.1 Pro, Gemini 4 Neon, GPT 6.2 Sol. The image itself carries no labels; the order follows `examples/roses-2026-12-09`.*

## Abstract

Chat models can write SVG, but the usual workflow shows only the finished file. This tool records the model's token stream with timestamps, closes the unfinished document at every step so a browser can render the prefix, and replays the log as a live drawing: background first, then stem and leaves, then the subject, then fine detail. The same replay runs for several models at once, stretched to equal duration, which makes composition strategy and finishing quality directly comparable. It is a measurement and presentation tool for model-drawn vector art. It does not train or modify any model, and it is not a vectoriser.

## Why

- A finished SVG hides the process. The order in which a model lays down background, form and detail is visible only in the stream, and it differs a lot between models.
- Side-by-side comparison is only fair when every panel gets the same prompt, the same drawing brief and the same screen time. The grid page enforces the last one.
- Time, output size and cost per picture are recorded next to the log, so a pretty result can be weighed against what it took.
- Plain Node.js, no dependencies, no build step. Any OpenAI-compatible streaming endpoint works.

## Method

![Architecture](assets/architecture.svg)

1. `draw.mjs` sends one streaming chat-completion request (OpenRouter or any OpenAI-compatible endpoint) with a drawing brief from `references/` and appends every content chunk with its arrival time to `<tag>.log.jsonl` as it arrives, so an interrupted run keeps what was received. If a model rejects a request without reasoning, it retries with reasoning off, low effort, then the provider default. HTTP 402 and 429 are not treated as that signal: the same request is repeated after a growing wait (up to six attempts), so a credit or rate-limit refusal cannot silently switch a model into paid reasoning. One deadline (`--timeout-s`, default 900) covers the whole run.
2. `closeSvg()` (`assets/svg-core.js`) cuts the text at the last complete tag and closes every open element, so every prefix of the stream is a valid document. A test checks this at every prefix length of a sample.
3. The viewer pages replay the log. Each panel is an isolated `<img>` built from a Blob URL. Inline SVGs in one page share filter and gradient ids (`blur`, `grain`, ...) and corrupt each other; images do not.
4. `grid.html` normalises time per panel: every panel runs for `dur` seconds, and the preamble of gradient and filter definitions is skipped by starting just before the first visible shape.
5. Optional `cursor=1` adds a pointer and a typed Python-looking script (see [Decorative overlay](#decorative-overlay)).

Briefs (`skills/svg-open-drawer-live/references/`): `layers.txt` (plain layered illustration), `realism.txt` (painterly realism), `realism3d.txt` (volumetric look: three-quarter view, depth sort, subsurface glow, caustic water drops, no outlines).

## Install

Plugin form (namespaced command):
```
/plugin marketplace add GameOwerMedia/svg-open-drawer-live
/plugin install svg-open-drawer-live@svg-open-drawer-live
```
then `/svg-open-drawer-live:svg-open-drawer-live`. Manual form: copy `skills/svg-open-drawer-live` into `~/.claude/skills/` and use `/svg-open-drawer-live`.

Prerequisites: Node.js 20 or newer (CI runs 20, 22 and 24 on Linux, Windows and macOS) and `OPENROUTER_API_KEY` in the environment. There are no npm dependencies.

## Quick start

bash, zsh:
```
export OPENROUTER_API_KEY=...            # never commit this
S=skills/svg-open-drawer-live

node $S/scripts/draw.mjs --model openai/gpt-6.2-astra --prompt "a single photorealistic red rose with dewdrops" --tag rose --out runs

node $S/scripts/serve.mjs --runs runs --port 8372
# open http://localhost:8372/player.html?tag=rose
```

PowerShell:
```
$env:OPENROUTER_API_KEY = "..."          # never commit this
$S = "skills/svg-open-drawer-live"

node $S/scripts/draw.mjs --model openai/gpt-6.2-astra --prompt "a single photorealistic red rose with dewdrops" --tag rose --out runs

node $S/scripts/serve.mjs --runs runs --port 8372
# open http://localhost:8372/player.html?tag=rose
```

Compare several models, then view them together (bash form; in PowerShell use `$S` the same way and keep the command on one line):
```
node $S/scripts/batch.mjs --models "openai/gpt-6.2-astra,fable=anthropic/claude-fable-5.2" --prompt "a single sunflower, three-quarter view" --out runs --system-file $S/references/realism3d.txt
# http://localhost:8372/grid.html?tags=openai_gpt_6_2_astra,fable&dur=40&title=Sunflower&theme=dark
```
Model ids are examples; use ids from your OpenRouter account. Tags may contain letters, digits, `_`, `-` and `.` only.

Replay the recorded examples without an API key:
```
node $S/scripts/serve.mjs --runs examples/roses-2026-12-09
# http://localhost:8372/grid.html?tags=astra,fable,opus,kimi,neon,sol&dur=40&title=A%20photorealistic%20red%20rose%20with%20dewdrops
```

Run the tests (no key needed, a mock endpoint stands in for the API): `npm test`.

## Recordings

Screen recordings of the viewer pages, kept in [`assets/videos/`](assets/videos/). Click a picture to open the MP4 (GitHub shows it in its own player). All clips are silent H.264.

[![Six models paint the same rose](assets/videos/six-roses-replay.gif)](assets/videos/six-roses-replay.mp4)

*Six models, one rose, equal screen time (`grid.html`). Preview GIF at 2.5x speed; the full clip is [`six-roses-replay.mp4`](assets/videos/six-roses-replay.mp4), 43 s, 1920x1080. Replays `examples/roses-2026-12-09`.*

[![Three flowers by two models, with the decorative overlay](assets/videos/flowers-3d-cursor-overlay.gif)](assets/videos/flowers-3d-cursor-overlay.mp4)

*Sunflower, peony and orchid by two models (top row Fable, bottom row Astra), with the decorative cursor overlay (`cursor=1`). The typed code is generated from the shapes the model had already written; it did not produce the picture. Preview GIF at 2.5x speed; full clip [`flowers-3d-cursor-overlay.mp4`](assets/videos/flowers-3d-cursor-overlay.mp4), 40 s, 1920x1080. Replays `examples/flowers-3d-2026-12-09`.*

Single-model replays from an earlier round (`player.html`, one model, a different rose prompt; data in `examples/roses-single-2026-12-09`):

| Poster (links to the MP4) | Model | Clip | Replay speed |
|---|---|---|---|
| [![Gemini 4 Neon](assets/videos/rose-single-gemini-neon.jpg)](assets/videos/rose-single-gemini-neon.mp4) | Gemini 4 Neon | 34 s of a 119 s stream | x4 |
| [![GPT 6.2 Sol](assets/videos/rose-single-gpt-6-2-sol.jpg)](assets/videos/rose-single-gpt-6-2-sol.mp4) | GPT 6.2 Sol | 35 s of a 125 s stream | x4 |
| [![Kimi K3.1 Pro](assets/videos/rose-single-kimi-k3-1-pro.jpg)](assets/videos/rose-single-kimi-k3-1-pro.mp4) | Kimi K3.1 Pro | 36 s of a 59 s stream | x2 |

How they were made and what was changed afterwards:

- Recorded on 2026-12-09 from the viewer pages in a headless browser with an external screen recorder (WebM). This repository contains no recorder, so the clips cannot be regenerated with one command; the pages and data they show can be replayed from `examples/` as above.
- Converted to H.264 with ffmpeg (CRF 21 to 24, no audio, metadata stripped). The start of each raw recording was cut to remove the page load; the three single-model clips were cut a few seconds further to drop a remaining blank white page. No frame content was altered.
- The Gemini run ended after 14,000 output tokens without a closing tag, so its SVG never completed; the viewer closes the prefix, which is why the clip shows a finished-looking rose and `examples/roses-single-2026-12-09` has no `.svg` for it.
- Poster images are the last frame of each clip.

## Decorative overlay

![Cursor mode: pointer and typed script over six panels](assets/cursor-mode.png)

*Screenshot of `grid.html?...&cursor=1` while the six flower panels are still painting.*

With `cursor=1` the viewer glides a pointer to each new shape and types one line of Python-looking code derived from that shape's attributes. It is a visual effect only: the script is never executed and did not produce the drawing. If you publish such a video, say so.

For safety the overlay never reads the model's SVG directly. `SvgCore.sanitizeSvg()` rebuilds a reduced copy from an allow-list (drawable shapes, groups, gradients, two filter primitives; geometry and paint attributes only), and only that copy is parsed and measured. Scripts, styles, links, images, text, ids, classes, event handlers, filters, masks and any value with markup or an external `url()` are dropped. `tests/sanitize.test.mjs` covers this on a booby-trapped document and on every recorded example.

## Configuration

| Name | Where | Default | Meaning |
|---|---|---|---|
| `OPENROUTER_API_KEY` | environment | required | API key, sent only as a bearer header |
| `OPENROUTER_BASE_URL` | environment | `https://openrouter.ai/api/v1` | any OpenAI-compatible endpoint |
| `SVG_OPEN_DRAWER_COST_LOG` | environment | unset | file that receives one cost line per run |
| `--max-tokens` | draw, batch | 32000 | output limit; large pictures need it |
| `--temperature` | draw, batch | 0.7 | sampling temperature |
| `--timeout-s` | draw, batch | 900 | deadline for the whole run in seconds; the log received so far is kept and `meta.json` gets an `error` field |
| `SVG_OPEN_DRAWER_RETRY_MS` | environment | 20000 | base wait in ms before a retry after HTTP 402 or 429 (waits grow linearly, six attempts); the same request is repeated, the reasoning ladder is not advanced |
| `--system-file` | draw, batch | `references/realism.txt` | drawing brief |
| `--tag` | draw | model id with non-word characters replaced by `_` | output name; letters, digits, `_`, `-`, `.` only |
| `--port` | serve | 8372 | `0` picks a free port; binds to the loopback interface only |
| `cursor`, `theme`, `dur`, `cols`, `speed`, `t`, `title` | page query | see SKILL.md | viewer options |

## Evaluation

What was measured: wall time, output size and cost per run, taken from the API's usage report, for the same subject on several models, on 2026-12-09 through OpenRouter. Raw logs, SVGs and meta files are in `examples/`. Replay any of them with the server and `--runs examples/<folder>`.

Re-run: `node skills/svg-open-drawer-live/scripts/batch.mjs ...` with your own key. Model output is sampled, so a re-run gives different pictures, and prices and model ids change. The numbers below are not reproducible bit for bit.

Reasoning mode differs between rows and affects time and cost. Each `meta.json` records the step of the retry ladder the provider accepted: `effort: low` for every run below except Kimi K3.1 Pro, which ran with reasoning off. The rows are therefore not like-for-like.

Same rose, brief `realism.txt`, one sample per model (`examples/roses-2026-12-09`; figure above):

| Model | Seconds | Output tokens | Cost (USD) | Reasoning |
|---|---|---|---|---|
| GPT 6.2 Astra | 60 | 3,078 | 0.126 | low |
| Claude Fable 5.2 | 127 | 12,805 | 0.517 | low |
| Claude Opus 5.5 | 33 | 3,641 | 0.075 | low |
| Kimi K3.1 Pro | 274 | 18,387 | 0.185 | off |
| Gemini 4 Neon | 166 | 20,254 | 0.305 | low |
| GPT 6.2 Sol | 166 | 7,253 | 0.073 | low |

Three different flowers, brief `realism3d.txt`, two models, one sample each (`examples/flowers-3d-2026-12-09`; top row Fable, bottom row Astra; columns sunflower, peony, orchid):

![Sunflower, peony, orchid by two models](assets/flowers-3d.png)

*Top row: Claude Fable 5.2. Bottom row: GPT 6.2 Astra. Columns: sunflower, peony, orchid.*

| Model | Subject | Seconds | Output tokens | Cost (USD) |
|---|---|---|---|---|
| Claude Fable 5.2 | sunflower | 116 | 12,115 | 0.491 |
| Claude Fable 5.2 | peony | 140 | 14,033 | 0.568 |
| Claude Fable 5.2 | orchid | 170 | 16,478 | 0.666 |
| GPT 6.2 Astra | sunflower | 57 | 3,235 | 0.134 |
| GPT 6.2 Astra | peony | 48 | 2,633 | 0.110 |
| GPT 6.2 Astra | orchid | 61 | 3,279 | 0.136 |

Earlier single-model round, a slightly different rose prompt ("realistic" instead of "photorealistic", plus a soft studio background), one sample each (`examples/roses-single-2026-12-09`; the system brief used for it was not recorded):

| Model | Seconds | Output tokens | Cost (USD) | Reasoning | Note |
|---|---|---|---|---|---|
| Gemini 4 Neon | 119 | 14,000 | 0.211 | low | stream ended before the closing tag |
| GPT 6.2 Sol | 125 | 5,543 | 0.056 | low | |
| Kimi K3.1 Pro | 59 | 13,879 | 0.139 | off | |

Observations (one reviewer, one sample per cell, no quality metric): the orchids and sunflowers show depth, translucent petals and soft light; the peonies read as dahlias or zinnias in both rows; no picture is mistakable for a photograph. An earlier round with a plain layered brief produced visibly flatter results. Before this round, a locally run open vector-graphics model (OmniSVG 1.1 4B, 4-bit) was tried on two icons and three flower prompts: the icons were correct, the flowers were not usable. That test is not part of this repository.

Not measured: any automatic image-quality score, human preference across several raters, variance across seeds, or cost on other providers.

## Limitations and threat model

- Output is vector art with simulated depth, not a 3D render and not a photograph. Quality depends on the model, the brief and luck.
- Cost scales with output length; large pictures from frontier models cost around half a dollar each in the runs above. The tool does not estimate cost before a run; `batch.mjs` prints the total afterwards. Start with one model, check the table above against your provider's prices, and set `--max-tokens` accordingly.
- **Decorative overlay.** With `cursor=1` the pointer and the typed script are generated from the shapes the model had already written. The script is never executed and did not produce the picture. If you publish such a video, say so.
- Video recording is not part of this repository. The clips in `assets/videos/` were recorded with an external tool (see [Recordings](#recordings)).
- Heavy filters (`feTurbulence`, large blurs) make some pictures slow to paint; the page waits for each image to decode, so very large outputs replay below real time.
- Model output is untrusted. Panels use `<img>`, which does not run script. The overlay measures a reduced copy of the SVG rebuilt from an allow-list (`sanitizeSvg`; see [Decorative overlay](#decorative-overlay)). The server binds to the loopback interface and refuses path traversal (tested).
- **Test coverage of the browser layer.** The Node scripts, the server, `closeSvg` and `sanitizeSvg` are covered by automated tests. `player.html`, `grid.html` and `painter.js` have no automated browser tests. After the last change to them, `grid.html` with `cursor=1` was opened in headless Chrome on the recorded flower examples (pointer and typed code appeared in all six panels) and `player.html` on a run containing the booby-trapped document from the sanitiser test (the page stayed intact and the overlay's copy held only the reduced shapes). That check is manual and not part of the test suite. After changing these files, open both pages on an example run yourself.
- The key is read from the environment and sent only in the `Authorization` header; tests assert that it does not appear in any output file, console stream or error text.
- A run that stalls ends at `--timeout-s` with exit code 1; what arrived before that stays on disk.

## FAQ

**Does the tool run code the model wrote?** No. The model returns SVG, which is data. The viewer shows it in an `<img>` and the overlay script is decorative text.

**Which providers work?** Any endpoint that streams OpenAI-style chat completions. The `usage.include` request flag and the cost field are OpenRouter features; on other endpoints the cost is recorded as `null`.

**Why does a replay not take as long as the model did?** `player.html` can speed it up (`speed=`), and `grid.html` stretches every panel to the same `dur`. The recorded timestamps are in the log.

**A picture is incomplete. Is that a bug?** Not necessarily. If the model hits the output limit or a timeout, no closing tag arrives. The viewer closes the prefix and shows what exists; the meta file says `complete_svg: false` and no `.svg` is written.

**Can I record a video?** Yes, with any screen or headless-browser recorder; `&t=` gives stills and `window.__done` marks the end. Recording is not automated here.

**Are the model ids real?** They are the ids used on the dates above. Ids and prices change; take current ones from your provider.

## Related work

- [OmniSVG](https://github.com/OmniSVG/OmniSVG) and [StarVector](https://github.com/joanrod/star-vector): open models trained specifically to emit SVG.
- [Chat2SVG](https://arxiv.org/abs/2411.16602): LLM plus diffusion hybrid for text-to-SVG.
- [VectorFusion](https://arxiv.org/abs/2211.11319) and [PyTorch-SVGRender](https://github.com/ximinng/PyTorch-SVGRender): optimisation-based text-to-SVG and a toolkit that bundles several such methods.

This project differs in scope: it does not generate vectors itself, it records and replays what general chat models write and compares them.

## Roadmap

Automated recording script with fixed-rate frame capture; browser-level tests for the viewer pages; a fixed evaluation set with human ratings; seeded sampling where providers allow it.

## Citation

See `CITATION.cff`.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`. Copyright (c) 2026 OverJK. The project name and logo are trademarks and are not covered by the license; see [`TRADEMARKS.md`](TRADEMARKS.md).
