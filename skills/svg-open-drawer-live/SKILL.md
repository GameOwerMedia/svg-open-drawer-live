---
name: svg-open-drawer-live
description: Make a language model paint a picture as SVG code through OpenRouter, record the stream with timestamps, and replay it live in a browser layer by layer (background, subject, fine detail). Also runs several models on the same subject in parallel and shows them side by side with equal duration, optionally with a decorative pointer and typed-script overlay. Use when the user wants to watch a model draw, compare models on a drawing task, or record such a replay as video.
argument-hint: "<subject> [--model <id>] [--models a,b,c]"
---

# SVG Open Drawer Live

A model writes an SVG document token by token. This skill logs every piece with its time, closes the unfinished prefix at each step so a browser can draw it, and replays the log as a live drawing.

## Prerequisites
- Node.js 20 or newer. No npm install.
- `OPENROUTER_API_KEY` in the environment. Never paste the key into a file, a prompt or a log. `OPENROUTER_BASE_URL` overrides the endpoint (any OpenAI-compatible streaming API).
- For video: a browser you can record (see "Recording").

## Draw one picture
```
node "${CLAUDE_PLUGIN_ROOT:-skills/svg-open-drawer-live}/scripts/draw.mjs" --model <openrouter-model-id> --prompt "<subject>" --tag <name> --out <runs-dir>
```
Prompts: `--system-file references/realism.txt` (default, painterly realism), `references/realism3d.txt` (volumetric, three-quarter view, depth sorted), `references/layers.txt` (plain layered illustration). Output: `<tag>.log.jsonl`, `<tag>.svg` (only if the document is complete), `<tag>.meta.json` (timings, usage, cost).

Some models refuse to run without reasoning. The script retries with reasoning off, then low effort, then the provider default, and records the mode in the meta file. The log is written as the stream arrives; a run that stalls stops at `--timeout-s` (default 900, exit code 1) and keeps what it received. `--tag` may contain letters, digits, `_`, `-` and `.` only.

## Compare models
```
node scripts/batch.mjs --models "openai/gpt-x,claude=anthropic/claude-y" --prompt "<subject>" --out <runs-dir>
```
Prints one table (complete, seconds, characters, cost) and the total. A `tag=` prefix names the output; exit code 1 if any run failed.

## Watch it
```
node scripts/serve.mjs --runs <runs-dir> --port 8372
```
- `/player.html?tag=<tag>[&speed=2][&cursor=1][&theme=dark]`
- `/grid.html?tags=a,b,c,d,e,f[&cols=3][&dur=40][&title=<text>][&cursor=1][&theme=dark]`: every panel lasts exactly `dur` seconds; `title` is the only text.
- `cursor=1` adds a decorative pointer and a typed Python-looking script. It is a visual effect: the script is generated from the shapes the model already wrote and is never run. Say so whenever the result is shown to someone else.
- Add `&t=<seconds>` (player) or `&t=<0..1>` (grid) for a still; `window.__done` is true when painting has finished.

## Recording
Record the page with any headless-browser video recorder or a screen recorder, then cut the lead-in. Playwright's `recordVideo` works; keep the first seconds out because the page loads before drawing starts. Check a few frames before delivering.

## Rules
- Cost is real. Fable-class models cost about 0.5 USD per large picture in the measured runs. The scripts do not estimate cost in advance: work out a rough figure from the README table, tell the user before a batch and keep to their limit.
- Treat model output as untrusted. The viewer shows it in an isolated image, and the overlay reads only a reduced copy rebuilt by `SvgCore.sanitizeSvg` from an allow-list; do not widen that.
- State exactly what was edited when you show results. Quality judgements here are the reviewer's opinion, not a metric.
