# @mermaid-js/mermaid-cli 11.12.0 programmatic API

Package is ESM (`"type": "module"`). `exports["."]` -> `import` only, `./src/index.js` (types: `./dist-types/src/index.d.ts`). No `main` field and no `require` condition, so CommonJS code must use dynamic `import()`.

Binary: `mmdc` -> `./src/cli.js`.

Named exports of `src/index.js`: `run`, `renderMermaid`, `cli`, `error`.

- `renderMermaid(browser, definition, outputFormat, { viewport, backgroundColor = 'white', mermaidConfig = {}, myCSS, pdfFit, svgId, iconPacks = [], iconPacksNamesAndUrls = [] } = {})`
  -> `Promise<{ title: string | null, desc: string | null, data: Uint8Array }>`.
  `browser` is a puppeteer `Browser` or `BrowserContext`; `outputFormat` is `"svg" | "png" | "pdf"`.
- `run(input, output, { puppeteerConfig = {}, quiet = false, outputFormat, parseMMDOptions, artefacts } = {})`
  -> `Promise<void>`. Launches its own browser; `input` is a file path (or stdin marker), `output` a file path.
- `cli()` -> `Promise<void>`: commander-based entry point used by `mmdc`.
- `error(message)`: prints an error and exits the process.

Not exported: `parseMMD` (only referenced in doc comments / type name `ParseMDDOptions`).
