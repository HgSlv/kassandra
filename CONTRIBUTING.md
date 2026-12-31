# Contributing

## Build from source

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
git clone https://github.com/HgSlv/kassandra.git
cd kassandra
npm install
npm run build
./bin/run.js build ./test-diagrams -o out.svg -r main
```

This builds the diagrams in `./test-diagrams` into `out.svg`. If Chrome cannot start its sandbox, add `-p puppeteer-config.json`; the file is already in the repository. Run `npm link` to use your copy as the `kassandra` command.

## Live preview

```bash
npm run dev
```

This builds the `test-diagrams` presentation, serves it at `http://localhost:3000/` and watches the `.mmd` files. On every save it re-renders only the diagrams that changed (in one warm headless Chrome) and live-reloads the browser at the current zoom position; a failed build shows a red banner and keeps the last good presentation. Edits under `src/` restart it.

The script passes `-p puppeteer-config.json` (Chrome without its sandbox, for restricted Linux hosts). To use another input directory, port or output file, run the entry directly, e.g. `npx tsx watch src/entrypoints/dev-server/main.ts ./my-diagrams -r main --port 3001 -o out.svg`.

## Checks

```bash
npm run check   # types, lint, formatting and the map of Kassandra's own code
npm test        # unit tests
npm run test:e2e
```

The last one runs the browser tests. They depend on timing, so run them while no other Chrome is busy. Do it before merging, because a merge can publish a new version. Pull requests run the first two, a quick build and one browser test.

## Files to build again after a change

```bash
npm run build
./bin/run.js build ./test-diagrams -o examples/test-diagrams.svg -r main -p puppeteer-config.json
./bin/run.js build ./test-diagrams-c4 -o examples/c4-banking.svg -r system-context -p puppeteer-config.json
```

`npm run map` draws [docs/architecture.svg](docs/architecture.svg), the map of Kassandra's own `src/`. `npm run check` runs that too.

## Releases

Every merge to `main` runs the checks and then [semantic-release](https://semantic-release.gitbook.io/semantic-release/), which reads the pull request's title to decide whether to publish a new version to npm:

| Title starts with                         | New version   |
| ----------------------------------------- | ------------- |
| `fix:` or `perf:`                         | 1.0.1 → 1.0.2 |
| `feat:`                                   | 1.0.1 → 1.1.0 |
| any kind with `!`, such as `feat!:`       | 1.0.1 → 2.0.0 |
| `docs:`, `refactor:`, `test:` or `chore:` | none          |

The version in `package.json` is not updated on `main`. The [releases page](https://github.com/HgSlv/kassandra/releases) shows the current one.

## How the zoom works

Kassandra draws each diagram in a headless Chrome, reads the SVGs and works out where every box is. It then puts a copy of each child diagram, scaled down on its own white backdrop, inside every box that links to it. Zoomed out, that copy is transparent and ignores the mouse, so the box shows its own label.

Clicking the box changes the end of the address, for example to `#diagram-auth`. The CSS selectors `:target` and `:has()` react to that: one camera moves and scales the whole presentation until the child fills the window, while the child fades in over the box. Its parents stay drawn, so deeper levels nest inside each other.

The camera works in a fixed space of 1200x800, which the SVG declares as its `viewBox`, so the browser fits it to any window.
