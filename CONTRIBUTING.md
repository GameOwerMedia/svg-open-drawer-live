# Contributing

Issues and pull requests are welcome. Keep changes small and tested.

- Run `npm test` (Node.js 20 or newer, no dependencies). Tests use a mock streaming endpoint; no API key is needed.
- Do not commit keys, run directories with private subjects, or generated pictures you do not have the right to share.
- Pages must keep treating model output as untrusted (see the threat model in the README). Changes to `painter.js`, `player.html` or `grid.html` have no automated browser test: open both pages on an example run before submitting.
- Describe what you measured when you change a number in the README.
