<p align="center"><img src="assets/banner.svg" alt="SVG Open Drawer Live" width="100%"></p>

[![CI](https://github.com/GameOwerMedia/svg-open-drawer-live/actions/workflows/ci.yml/badge.svg)](https://github.com/GameOwerMedia/svg-open-drawer-live/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Claude Code skill](https://img.shields.io/badge/Claude%20Code-skill-6b4eff.svg)](skills/svg-open-drawer-live/SKILL.md)
[![Node.js 20+](https://img.shields.io/badge/node-%E2%89%A520-339933.svg)](package.json)

Watch a language model paint a picture as SVG code, layer by layer, and compare several models on the same subject.

**Live demo: <https://gameowermedia.github.io/svg-open-drawer-live/>** (replays recorded runs in your browser; nothing to install).

[![Seven models paint the same rose, each with its own painting cursor](assets/videos/roses-7-painting.gif)](assets/videos/roses-7-painting.mp4)

*Same prompt, seven models, one sample each, painted by the cursor (`grid.html?...&cursor=1`). Top row: GPT 6.2 Astra, Claude Fable 5.2, Claude Opus 5.5, Kimi K3.1 Pro. Bottom row: Gemini 4 Neon, GPT 6.2 Sol, Grok 4.7. The picture carries no labels. GIF at 2x speed; click it for the 40 s MP4 at 1280x720. Replays `examples/roses-2026-12-09`.*

## Abstract

Chat models can write SVG, but the usual workflow shows only the finished file. This tool records the model's token stream with timestamps, closes the unfinished document at every step so a browser can render the prefix, and replays the log as a live drawing: background first, then stem and leaves, then the subject, then fine detail. Optionally a painting cursor traces every element as it arrives, outline first and then the fill, so the replay looks like someone painting it. The same replay runs for several models at once, stretched to equal duration, which makes composition strategy and finishing quality directly comparable. It is a measurement and presentation tool for model-drawn vector art. It does not train or modify any model, and it is not a vectoriser.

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
5. Optional `cursor=1` replaces the plain replay with a painting cursor that traces each element in the order and at the time its tags arrived (see [Painting cursor](#painting-cursor)).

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
# http://localhost:8372/grid.html?tags=astra,fable,opus,kimi,neon,sol,grok&cols=4&dur=40&cursor=1&title=A%20photorealistic%20red%20rose%20with%20dewdrops
```

Run the tests (no key needed, a mock endpoint stands in for the API): `npm test`.

## Recordings

Recordings of the viewer pages, kept in [`assets/videos/`](assets/videos/). The GIFs play here; click one to open the MP4 (GitHub shows it in its own player). All clips are silent H.264.

[![Sunflower, peony and orchid by three models, painted by the cursor](assets/videos/flowers-3d-painting.gif)](assets/videos/flowers-3d-painting.mp4)

*Sunflower, peony and orchid, brief `realism3d.txt`, painting cursor on. Rows: Claude Fable 5.2, GPT 6.2 Astra, Grok 4.7. GIF at 2x speed, 960x540; full clip [`flowers-3d-painting.mp4`](assets/videos/flowers-3d-painting.mp4), 40 s, 1280x720. Replays `examples/flowers-3d-2026-12-09`.*

[![Grok 4.7 paints a single rose](assets/videos/rose-single-grok-4-7-painting.gif)](assets/videos/rose-single-grok-4-7-painting.mp4)

*Grok 4.7, single rose (`player.html`, x4, painting cursor on). GIF at 2x the clip speed; full clip [`rose-single-grok-4-7-painting.mp4`](assets/videos/rose-single-grok-4-7-painting.mp4), 33 s of a 133 s stream. Replays `examples/roses-single-2026-12-09/rose_grok47`.*

Older recordings without the cursor (plain replay, made before the painting cursor existed):

[![Six models paint the same rose](assets/videos/six-roses-replay.gif)](assets/videos/six-roses-replay.mp4)

*Six models, one rose, equal screen time (`grid.html`, no cursor). Preview GIF at 2.5x speed; full clip [`six-roses-replay.mp4`](assets/videos/six-roses-replay.mp4), 43 s, 1920x1080.*

| Poster (links to the MP4) | Model | Clip | Replay speed |
|---|---|---|---|
| [![Gemini 4 Neon](assets/videos/rose-single-gemini-neon.jpg)](assets/videos/rose-single-gemini-neon.mp4) | Gemini 4 Neon | 34 s of a 119 s stream | x4 |
| [![GPT 6.2 Sol](assets/videos/rose-single-gpt-6-2-sol.jpg)](assets/videos/rose-single-gpt-6-2-sol.mp4) | GPT 6.2 Sol | 35 s of a 125 s stream | x4 |
| [![Kimi K3.1 Pro](assets/videos/rose-single-kimi-k3-1-pro.jpg)](assets/videos/rose-single-kimi-k3-1-pro.mp4) | Kimi K3.1 Pro | 36 s of a 59 s stream | x2 |

How they were made and what was changed afterwards:

- Painting-cursor clips (2026-12-09): recorded frame by frame. A local Playwright script (not part of this repository) opened the page with `rec=1`, called `window.__frame()` for every frame at a fixed rate (25 fps for the MP4s, 6 fps of screen time for the GIFs), waited until the frame was on screen and took a screenshot; ffmpeg encoded the frames (H.264, metadata stripped; GIFs with a 256-colour palette at 12 fps, last frame held for 2.5 s). Because every frame waits for its images, the clips have no dropped or late frames, also where the live page would stutter. Frames were not edited.
- Plain-replay clips (2026-12-09, earlier): recorded from the viewer pages in a headless browser with an external screen recorder (WebM), converted to H.264 with ffmpeg (no audio, metadata stripped), lead-in cut. They were re-encoded once more so that the repository's privacy scanner does not mistake random bytes for file paths; no frame content was altered. Poster images are the last frame of each clip.
- The Gemini run ended after 14,000 output tokens without a closing tag, so its SVG never completed; the viewer closes the prefix, which is why the clip shows a finished-looking rose and `examples/roses-single-2026-12-09` has no `.svg` for it.

## Painting cursor

![Painting cursor: nine panels while the cursor traces outlines and hatches fills](assets/painting-cursor.png)

*One frame of `grid.html?...&cursor=1` on the three-model flower run. Each panel has its own cursor; partly painted elements show the traced outline band and the hatch passes.*

With `cursor=1` a brush-shaped cursor paints the picture. Every drawable element of the model's SVG (`path`, `circle`, `ellipse`, `rect`, `polygon`, `polyline`, `line`) becomes visible only where the cursor has passed:

1. The cursor travels from where it stopped to the start of the element.
2. It traces the element's outline. Positions come from `getPointAtLength` on the element, so the cursor follows the real geometry, and a band along the traced part of the outline is revealed.
3. For a filled element it then hatches across the element's bounding box in alternating passes, and the fill appears behind the passes. Stroke-only elements (`fill="none"`, lines, polylines) skip this step.
4. When the cursor leaves, the element is shown complete and the next one starts.

Timing (`assets/paint-core.js`, tested in Node):

- An element is never painted before its tag arrived in the recorded stream. One cursor paints the elements one after another, in document order.
- Each element gets a screen-time budget from its outline length and hatch length (0.1 to 1.4 s, plus 0.05 to 0.3 s of travel). If the budgets do not fit, all of them are shortened by one common factor, so the last element finishes with the panel. While the model is still writing and the cursor has nothing to do, it paints up to 2.5x slower instead of waiting.
- The replay gets a short tail after the last token (3 % of the stream, at least 0.8 s) so the last elements can be painted too. On `grid.html` the tail lies inside `dur`: every panel still lasts exactly `dur` seconds and all panels finish together.

What you see is still the model's own SVG. For element k the page rasterises the stream prefix that ends with element k (in an isolated image, as in the plain viewer) and draws it through a mask made of the cursor's trail, on top of the prefix that ends with element k-1. Gradients, blur and transparency therefore look exactly as the model wrote them. Consequences: a blur halo can show slightly outside the traced area; content the cursor does not trace (`<text>`, `<use>`, `<image>`) appears when the element after it is finished; an element is complete when the cursor leaves it, even if the hatch did not reach every pixel.

The cursor's path is generated from the finished geometry; the model wrote only SVG and did not draw with a cursor. Order and timing come from the stream, the motion inside an element does not. The previous version of this option typed a Python-looking script beside the pointer; it was removed, because the cursor itself now does the painting.

For safety the cursor never reads the model's SVG directly. `SvgCore.sanitizeSvg()` rebuilds a reduced copy from an allow-list (drawable shapes, groups, gradients, two filter primitives; geometry and paint attributes only), and only that copy is parsed and measured; it is removed from the page after measuring. Scripts, styles, links, images, text, ids, classes, event handlers, filters, masks and any value with markup or an external `url()` are dropped. The painting itself is a `<canvas>`, and `painter.js` builds its own DOM without HTML strings. `tests/sanitize.test.mjs` covers this on a booby-trapped document and on every recorded example; `tests/paint-core.test.mjs` checks that the list of painted elements matches the sanitised copy on every example.

For recording, `rec=1` stops the page from playing on its own and exposes `window.__frame(x)` (stream seconds on `player.html`, fraction 0 to 1 on `grid.html`), which resolves once that moment is fully on screen.

## Image compression mode (experimental)

[![Four JSC reconstructions painted splat by splat by the cursor](assets/videos/jsc-painting.gif)](bench/results/example-2026-12-10/results.md)

*Grok 4.7 redraws four source images as JSC (left to right: a rose and a sunflower rendered from this repository's examples, NASA's Earthrise, a public-domain meadow photo). The replay uses `grid.html?...&cursor=1`: every splat grows under the brush in the order the model wrote it. GIF at 12 fps, 960x300, last frame held for 2.5 s.*

The same stream recorder can work as a **parametric, non-pixel image coder**: give the model a reference image (`--image`) and it writes a compact description that a browser renders back. Two output formats:

- **SVG** (`--format svg`, default): the model writes an SVG document; the viewer shows it as an isolated `<img>`, exactly like the drawing mode.
- **JSC, "JavaScript Splatted Canvas"** (`--format jsc`): a declarative, versioned JSON list of soft elliptical splats (position, radii, rotation, colour, opacity, hardness), rectangles, paths and gradients on a canvas of a given size. Despite the name, **no model-written JavaScript is ever run**: JSC is data. `assets/jsc-core.js` validates it against an allow-list (known op kinds and keys only, hex colours only, SVG path letters and numbers only, every number clamped, at most 20,000 ops, 4096 px per side, 2 MB per document) and renders it with the Canvas 2D API. It uses `filter: blur()`, blend modes, `OffscreenCanvas` (for the replay's bake layer), `colorSpace: "display-p3"` on wide-gamut screens and `willReadFrequently` for read-back, each behind feature detection with a fallback. Batches of splats are stored as rows (`{"o":"E","d":[[x,y,rx,ry,deg,"#hex",a],...]}`), which keeps documents small.

```
# one image, one format (vision model required; Grok 4.7 accepts images on OpenRouter)
node skills/svg-open-drawer-live/scripts/draw.mjs --model x-ai/grok-4.7 --image photo.jpg --format jsc --tag photo_jsc --out runs
# replay it, splat by splat
node skills/svg-open-drawer-live/scripts/serve.mjs --runs runs --port 8372
# http://localhost:8372/player.html?tag=photo_jsc&cursor=1
```

### Benchmark

```
npm run bench -- photo1.jpg photo2.png --formats svg,jsc --budget-usd 2
npm run bench -- --prompt "a red rose"            # no source image: size, cost and render time only
npm run bench -- photo1.jpg --reuse --no-generate  # measure again without calling the model
```

`bench/bench.mjs` runs every source image in every format and writes `bench/results/<run>/results.json`, `results.md` and side-by-side PNGs (`sbs/`: source | reconstruction). It is plain Node (no npm dependencies). Rendering and quality need Playwright with Firefox (default, as Mozilla's engine) or Chromium (fallback, noted in the results); without Playwright the size and generation columns are still filled. It stops generating before the worst case of the next run would pass `--budget-usd` (default 2).

| Column | Definition |
|---|---|
| output, gzip | Bytes of the SVG as written by the model, or of the validated JSC document written back compactly (`JscCore.stringify`); gzip level 9 in brackets, which is what a server would send. |
| bpp | Bits per pixel of the gzip output at the source's pixel count. |
| saved | 1 - gzip output bytes / source file bytes (the source as stored: PNG, WebP or JPEG). `results.json` also has the savings in bits and for the raw output. |
| SSIM | Luma SSIM, 11x11 Gaussian window, sigma 1.5, K1 0.01, K2 0.03 (Wang et al. 2004), in plain JavaScript (`bench/metrics.js`, tested). 1 is identical. |
| PSNR | Over R, G and B, in dB. |
| LPIPS | Optional: `bench/lpips.py` with `pip install lpips torch torchvision pillow` (AlexNet, Zhang et al. 2018, [PerceptualSimilarity](https://github.com/richzhang/PerceptualSimilarity)). Lower is better. Skipped, with a note, when the packages are missing. |
| gen s, tokens, cost | Wall time of the stream, prompt and completion tokens and cost from OpenRouter's `usage` field. Completion tokens include reasoning tokens (mandatory for Grok 4.7). |
| render ms | Mean of the warm renders (decode and draw at the source size) in the headless browser; the first, cold render is in `results.json`. Browsers coarsen timers, so treat single digits as rough. |
| FLOPs (est.) | **Estimate**: 2 x active parameters x (prompt + completion tokens) ([Kaplan et al. 2020](https://arxiv.org/abs/2001.08361)). xAI does not publish Grok 4.7's size; the default of 1e11 active parameters is a placeholder (`--active-params`). |
| H100 / CPU Wh (est.) | **Estimate**: FLOPs / (peak x 30 % utilisation) x power. [H100 SXM](https://www.nvidia.com/en-us/data-center/h100/): 989 TFLOPS dense BF16, 700 W. CPU: a Dell laptop with an Intel Core Ultra 7 165H, 28 W base power, assumed 1 TFLOPS peak (hypothetical: such a model does not run on a laptop). |
| phone mJ (est.) | **Estimate**: LTE download energy of the original file versus the gzip output plus rendering on the phone. LTE uses the power model of [Huang et al., MobiSys 2012](https://feng-qian.github.io/paper/lte_mobisys12.pdf) (Table 4: 51.97 mW/Mbps x throughput + 1288.04 mW) at an assumed 10 Mbps. Rendering is the measured render time x 3 (assumed phone slowdown) x 2 W (assumed busy CPU core). The LTE tail and promotion energy (about 12.6 J per download in the same paper) is the same for both and is not added. |

All assumptions live in `bench/estimates.mjs` and are copied into every `results.json`.

### Example run (2026-12-10, Grok 4.7)

Four 512 px inputs (`bench/inputs/`, sources below), both formats, Firefox 155 headless for rendering, LPIPS skipped (torch not installed on the test machine). Full table with FLOP and energy estimates: [`bench/results/example-2026-12-10/results.md`](bench/results/example-2026-12-10/results.md).

| input (source size) | format | output (gzip) | bpp | saved | SSIM | PSNR dB | gen s | tokens in / out | cost USD | render ms | phone mJ original / vector (est.) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| rose (PNG, 468 KB) | SVG | 6,504 B (1,818 B) | 0.056 | 99.6 % | 0.660 | 15.7 | 25 | 1,749 / 3,005 | 0.020 | 12.7 | 694 / 79 |
| rose (PNG, 468 KB) | JSC | 5,571 B (2,012 B) | 0.061 | 99.6 % | 0.624 | 16.8 | 130 | 2,155 / 10,919 | 0.068 | 8.3 | 694 / 53 |
| sunflower (WebP, 23 KB) | SVG | 5,404 B (1,296 B) | 0.040 | 94.5 % | 0.695 | 14.4 | 15 | 1,749 / 2,122 | 0.015 | 19.4 | 34 / 118 |
| sunflower (WebP, 23 KB) | JSC | 5,249 B (1,753 B) | 0.053 | 92.5 % | 0.697 | 15.3 | 163 | 2,155 / 14,384 | 0.089 | 20.9 | 34 / 128 |
| Earthrise (JPEG, 18 KB) | SVG | 3,130 B (1,081 B) | 0.033 | 94.2 % | render failed | - | 17 | 1,749 / 1,772 | 0.012 | - | - |
| Earthrise (JPEG, 18 KB) | JSC | 4,205 B (1,522 B) | 0.046 | 91.9 % | 0.816 | 17.5 | 89 | 2,155 / 7,327 | 0.047 | 3.6 | 27 / 24 |
| meadow (JPEG, 84 KB, 384x512) | SVG | 6,550 B (2,083 B) | 0.085 | 97.6 % | 0.133 | 11.8 | 43 | 1,685 / 4,421 | 0.028 | 15.5 | 125 / 96 |
| meadow (JPEG, 84 KB, 384x512) | JSC | 6,198 B (2,244 B) | 0.091 | 97.4 % | 0.153 | 13.2 | 54 | 2,091 / 5,073 | 0.033 | 6.9 | 125 / 44 |

Total for the eight generations: **0.311 USD**, 15,488 prompt and 49,023 completion tokens. Estimated generation compute was 7e14 to 3.3e15 FLOPs per image, about 0.5 to 2.2 Wh on an H100 under the stated assumptions (see the full table). The Earthrise SVG failed to render because the model wrote a wrong SVG namespace (`http0://...`); the output is kept as written and the row says so.

| SVG | JSC |
|---|---|
| ![Rose: source and SVG reconstruction](bench/results/example-2026-12-10/sbs/rose-kimi_svg.jpg) | ![Rose: source and JSC reconstruction](bench/results/example-2026-12-10/sbs/rose-kimi_jsc.jpg) |
| ![Meadow: source and SVG reconstruction](bench/results/example-2026-12-10/sbs/yellow-flowers-pd_svg.jpg) | ![Meadow: source and JSC reconstruction](bench/results/example-2026-12-10/sbs/yellow-flowers-pd_jsc.jpg) |

*Each image: source on the left, reconstruction on the right, rendered at the source size by `bench/render.html`. Side-by-sides re-encoded as JPEG for the repository.*

**What this shows, honestly.** The outputs are 1 to 2 KB after gzip, so the byte savings look huge, but the quality is that of a stylised redraw, not of a codec: SSIM 0.13 to 0.82 and PSNR 12 to 18 dB, with invented or missing detail (petal counts, tree trunks, the meadow's rocks). The cases that look best are the two sources that were vector renders to begin with. The run has no same-size JPEG or WebP baseline, which would be the fair comparison, and the estimates (FLOPs, Wh, phone energy) are order-of-magnitude figures built from the assumptions above, not measurements. Encoding costs seconds to minutes of a large model (JPEG encoding takes milliseconds), so the idea only pays off when one image is generated once and downloaded very many times. For small files the LTE tail energy (about 12.6 J per download) is larger than either transfer.

**Inputs.** `rose-kimi.png` and `sunflower-astra.webp` are renders of `examples/roses-2026-12-09/kimi.svg` and `examples/flowers-3d-2026-12-09/astra_sunflower.svg` from this repository. `earthrise-nasa.jpg`: "Earthrise", Apollo 8, NASA (photo by Bill Anders), public domain, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:NASA-Apollo8-Dec24-Earthrise.jpg). `yellow-flowers-pd.jpg`: "Yellow flowers in Bloom", USDA Forest Service, Pacific Southwest Region 5 (photo by Lisa DeHart), public domain, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Yellow_flowers_in_Bloom_(8412660186).jpg). Both photos were downscaled to 512 px on the long side and re-encoded as JPEG without metadata (`bench/inputs/SOURCES.md`).

**Related work.** CDN image optimisation such as [Cloudflare Polish](https://developers.cloudflare.com/images/polish/) and [Cloudflare Images](https://developers.cloudflare.com/images/) re-encodes and caches raster images (lossless or lossy, WebP and AVIF), which is the practical baseline for saving bytes. [GaussianImage](https://arxiv.org/abs/2403.08551) represents and compresses images with fitted 2D Gaussians, the optimised counterpart of JSC's splats. [primitive](https://github.com/fogleman/primitive) approximates images with geometric shapes by search instead of a language model. Gaussian splat viewers for 3D scenes, such as [antimatter15/splat](https://github.com/antimatter15/splat), [GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D) and [SuperSplat](https://github.com/playcanvas/supersplat), render millions of splats on the GPU; JSC is a much smaller 2D, Canvas 2D format meant to be written by a model token by token.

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
| `--system-file` | draw, batch | `references/realism.txt` (`jsc.txt`, `image-svg.txt` or `image-jsc.txt` for the other modes) | drawing brief |
| `--format` | draw, batch | `svg` | `jsc` asks for a JSC document (splats and canvas ops, see [Image compression mode](#image-compression-mode-experimental)) |
| `--image` | draw, batch | unset | reference JPEG, PNG or WebP (at most 20 MB) for image compression mode; `--prompt` becomes an optional note |
| `PLAYWRIGHT_MODULE` | environment (bench) | `playwright` | path of a Playwright install used for rendering |
| `LPIPS_PYTHON` | environment (bench) | `python3` (`python` on Windows) | interpreter with `lpips` and `torch` for the optional LPIPS column |
| `--tag` | draw | model id with non-word characters replaced by `_` | output name; letters, digits, `_`, `-`, `.` only |
| `--port` | serve | 8372 | `0` picks a free port; binds to the loopback interface only |
| `runs`, `cursor`, `rec`, `theme`, `dur`, `cols`, `speed`, `t`, `title` | page query | see SKILL.md | viewer options (`cursor=1`: painting cursor; `rec=1`: frame-by-frame recording) |

## Evaluation

What was measured: wall time, output size and cost per run, taken from the API's usage report, for the same subject on several models, on 2026-12-09 through OpenRouter. Raw logs, SVGs and meta files are in `examples/`. Replay any of them with the server and `--runs examples/<folder>`.

Re-run: `node skills/svg-open-drawer-live/scripts/batch.mjs ...` with your own key. Model output is sampled, so a re-run gives different pictures, and prices and model ids change. The numbers below are not reproducible bit for bit.

Reasoning mode differs between rows and affects time and cost. Each `meta.json` records the step of the retry ladder the provider accepted: `effort: low` for every run below except Kimi K3.1 Pro, which ran with reasoning off. The rows are therefore not like-for-like.

Same rose, brief `realism.txt`, one sample per model (`examples/roses-2026-12-09`; animation at the top):

| Model | Seconds | Output tokens | Cost (USD) | Reasoning |
|---|---|---|---|---|
| GPT 6.2 Astra | 60 | 3,078 | 0.126 | low |
| Claude Fable 5.2 | 127 | 12,805 | 0.517 | low |
| Claude Opus 5.5 | 33 | 3,641 | 0.075 | low |
| Kimi K3.1 Pro | 274 | 18,387 | 0.185 | off |
| Gemini 4 Neon | 166 | 20,254 | 0.305 | low |
| GPT 6.2 Sol | 166 | 7,253 | 0.073 | low |
| Grok 4.7 | 93 | 7,911 | 0.049 | low |

![Six of the roses as finished pictures](assets/roses.png)

*Finished pictures of the first six models (Grok 4.7 was added later; its rose is in the animation at the top). Top row: GPT 6.2 Astra, Claude Fable 5.2, Claude Opus 5.5. Bottom row: Kimi K3.1 Pro, Gemini 4 Neon, GPT 6.2 Sol.*

Three different flowers, brief `realism3d.txt`, three models, one sample each (`examples/flowers-3d-2026-12-09`; the still below shows the first two models, the [animation](#recordings) all three):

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
| Grok 4.7 | sunflower | 68 | 6,087 | 0.038 |
| Grok 4.7 | peony | 111 | 8,670 | 0.054 |
| Grok 4.7 | orchid | 69 | 6,213 | 0.039 |

Grok 4.7 (`x-ai/grok-4.7` on OpenRouter) was added after the other runs, with the same prompts, briefs and settings. It refuses requests without reasoning, so the retry ladder ran it with `effort: low`, like most rows. Its five runs cost 0.247 USD in total.

Earlier single-model round, a slightly different rose prompt ("realistic" instead of "photorealistic", plus a soft studio background), one sample each (`examples/roses-single-2026-12-09`; the system brief used for the first three was not recorded):

| Model | Seconds | Output tokens | Cost (USD) | Reasoning | Note |
|---|---|---|---|---|---|
| Gemini 4 Neon | 119 | 14,000 | 0.211 | low | stream ended before the closing tag |
| GPT 6.2 Sol | 125 | 5,543 | 0.056 | low | |
| Kimi K3.1 Pro | 59 | 13,879 | 0.139 | off | |
| Grok 4.7 | 133 | 11,000 | 0.068 | low | added later the same day with brief `realism.txt` |

Observations (one reviewer, one sample per cell, no quality metric): the orchids and sunflowers show depth, translucent petals and soft light; the peonies read as dahlias or zinnias in both rows; no picture is mistakable for a photograph. An earlier round with a plain layered brief produced visibly flatter results. Before this round, a locally run open vector-graphics model (OmniSVG 1.1 4B, 4-bit) was tried on two icons and three flower prompts: the icons were correct, the flowers were not usable. That test is not part of this repository.

Not measured: any automatic image-quality score, human preference across several raters, variance across seeds, or cost on other providers.

## Limitations and threat model

- Output is vector art with simulated depth, not a 3D render and not a photograph. Quality depends on the model, the brief and luck.
- Cost scales with output length; large pictures from frontier models cost around half a dollar each in the runs above. The tool does not estimate cost before a run; `batch.mjs` prints the total afterwards. Start with one model, check the table above against your provider's prices, and set `--max-tokens` accordingly.
- **Painting cursor.** With `cursor=1` the cursor's movement is generated from the finished geometry; the model wrote only SVG. The order and timing of elements come from the stream, the strokes inside an element do not. If you publish such a video, say so.
- Video recording is not part of this repository. The pages support frame-by-frame capture (`rec=1`, `window.__frame`), but the clips in `assets/videos/` were made with a local script that is not included (see [Recordings](#recordings)).
- Heavy filters (`feTurbulence`, large blurs) make some pictures slow to paint; the page waits for each image to decode, so very large outputs replay below real time. With the cursor, every element needs one raster of its stream prefix, so a live replay of many heavy panels can lag behind; frame-by-frame recording (`rec=1`) is not affected.
- Model output is untrusted. Panels use `<img>`, which does not run script. The painting cursor measures a reduced copy of the SVG rebuilt from an allow-list (`sanitizeSvg`; see [Painting cursor](#painting-cursor)) and inserts no model markup into the page. The server binds to the loopback interface and refuses path traversal (tested).
- **Test coverage of the browser layer.** The Node scripts, the server, `closeSvg`, `sanitizeSvg`, `drawableSpans` and the cursor's timing and geometry helpers (`paint-core.js`: scheduling, ordering, length budgets, hatch coverage) are covered by automated tests. `player.html`, `grid.html` and `painter.js` have no automated browser tests. After the last change to them they were opened in headless Chromium (Playwright 1.63) with `cursor=1`: `grid.html` on the flower runs (six and nine panels) and the rose run (seven panels), `player.html` on a single rose. There were no page errors, the page held only the canvases and the cursor icons (no model shapes), and frames were inspected by eye. That check is manual and not part of the test suite; after changing these files, open both pages on an example run yourself.
- **Image compression mode is experimental.** Reconstructions are stylised redraws, not faithful codecs; the benchmark has no same-size JPEG or WebP baseline yet, and its FLOP and energy columns are labelled estimates built from stated assumptions (see [Image compression mode](#image-compression-mode-experimental)). JSC documents are data: the validator and renderer (`jsc-core.js`) are unit-tested, the JSC replay (`jsc-painter.js`) was checked by hand in headless Chromium and Firefox like the other pages.
- The key is read from the environment and sent only in the `Authorization` header; tests assert that it does not appear in any output file, console stream or error text.
- A run that stalls ends at `--timeout-s` with exit code 1; what arrived before that stays on disk.

## FAQ

**Does the tool run code the model wrote?** No. The model returns SVG, which is data. The viewer shows it as an image; the painting cursor measures a sanitised copy and paints through a canvas.

**Which providers work?** Any endpoint that streams OpenAI-style chat completions. The `usage.include` request flag and the cost field are OpenRouter features; on other endpoints the cost is recorded as `null`.

**Why does a replay not take as long as the model did?** `player.html` can speed it up (`speed=`), and `grid.html` stretches every panel to the same `dur`. The recorded timestamps are in the log.

**A picture is incomplete. Is that a bug?** Not necessarily. If the model hits the output limit or a timeout, no closing tag arrives. The viewer closes the prefix and shows what exists; the meta file says `complete_svg: false` and no `.svg` is written.

**Can I record a video?** Yes. `&t=` gives stills and `window.__done` marks the end. With `cursor=1&rec=1` the page waits for you: call `window.__frame(x)` for each frame from a headless browser, take a screenshot when it resolves, and encode the frames with ffmpeg. A ready-made recorder is not included.

**Are the model ids real?** They are the ids used on the dates above. Ids and prices change; take current ones from your provider.

## Related work

- [OmniSVG](https://github.com/OmniSVG/OmniSVG) and [StarVector](https://github.com/joanrod/star-vector): open models trained specifically to emit SVG.
- [Chat2SVG](https://arxiv.org/abs/2411.16602): LLM plus diffusion hybrid for text-to-SVG.
- [VectorFusion](https://arxiv.org/abs/2211.11319) and [PyTorch-SVGRender](https://github.com/ximinng/PyTorch-SVGRender): optimisation-based text-to-SVG and a toolkit that bundles several such methods.

This project differs in scope: it does not generate vectors itself, it records and replays what general chat models write and compares them.

## Roadmap

A same-size JPEG and WebP baseline and LPIPS by default in the compression benchmark; a bundled recorder script built on `rec=1`; browser-level tests for the viewer pages; a fixed evaluation set with human ratings; seeded sampling where providers allow it.

## Contact

All contact goes through GitHub: questions, bugs and ideas in [issues](https://github.com/GameOwerMedia/svg-open-drawer-live/issues), security problems privately through [Report a vulnerability](https://github.com/GameOwerMedia/svg-open-drawer-live/security/advisories/new) (see [`SECURITY.md`](SECURITY.md)), and the maintainer's profile is [github.com/GameOwerMedia](https://github.com/GameOwerMedia).

## Citation

See `CITATION.cff`.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`. Copyright (c) 2026 OverJK. The project name and logo are trademarks and are not covered by the license; see [`TRADEMARKS.md`](TRADEMARKS.md).
