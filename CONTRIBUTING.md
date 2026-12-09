# Contributing

Issues (https://github.com/GameOwerMedia/svg-open-drawer-live/issues) and pull requests are welcome. Keep changes small and tested. Security problems go through private vulnerability reporting, see [SECURITY.md](SECURITY.md).

- Run `npm test` (Node.js 20 or newer, no dependencies). Tests use a mock streaming endpoint; no API key is needed.
- Do not commit keys, run directories with private subjects, or generated pictures you do not have the right to share.
- Pages must keep treating model output as untrusted (see the threat model in the README). Changes to `painter.js`, `player.html` or `grid.html` have no automated browser test: open both pages on an example run with and without `cursor=1` before submitting. The pure timing and geometry logic belongs in `paint-core.js`, which is tested in Node.
- Describe what you measured when you change a number in the README.
