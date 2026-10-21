---
applyTo: 'docs/**/*.md,README.md'
---

# PM / README-first Instructions

Use these rules when editing product or architecture docs:

- Start from user outcomes and constraints before proposing architecture.
- Keep one canonical narrative: README + diagram set should stay consistent.
- Prefer diagrams-as-code language (Mermaid/PlantUML/C4) over static-image descriptions.
- Mark uncertain architecture elements as assumptions or hypotheses.
- Keep docs practical: include commands, expected outputs, and concrete trade-offs.
- Avoid hype; explain decisions and alternatives clearly.

When relevant, mirror the current project example workflow:

1. `npm run build`
2. `./bin/run.js build ./test-diagrams -o final.svg -r main`
3. `npx --yes serve -l 3000 .`

Source reference for principles: `docs/pm_principles_daas.md`.
