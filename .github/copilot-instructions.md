# Copilot Repository Instructions

Kassandra is a CLI that compiles Mermaid diagram sets into a single zoomable SVG presentation.

## Working style

- Keep changes minimal and focused on the user request.
- Prefer simple, readable solutions over cleverness.
- Preserve existing CLI behavior and file structure unless explicitly asked.
- Treat README and diagram code as source-of-truth artifacts.

## Project conventions

- Main source is under `src/`.
- CLI entrypoints are under `bin/`.
- Example diagrams live in `test-diagrams/`.
- Documentation is under `docs/`.

## Build and run commands

- Install deps: `npm install`
- Build TypeScript: `npm run build`
- Generate current example SVG: `./bin/run.js build ./test-diagrams -o final.svg -r main`
- Live preview with incremental rebuilds: `npm run dev` (http://localhost:3000/); static files: `npx --yes serve -l 3000 .`

## Validation

- After code changes, run `npm run build`.
- If rendering behavior is affected, regenerate `final.svg` with the current example command.
- Avoid unrelated refactors or formatting-only edits.

## Documentation behavior

- Keep docs concise and implementation-oriented.
- When updating docs, align examples with the current working commands above.
