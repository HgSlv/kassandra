# Kassandra

A Pure CSS, infinite-zoom presentation generator powered by Mermaid.js. 

Kassandra takes a collection of Mermaid diagrams and compiles them into a **single, portable SVG file**. It uses a zero-JavaScript CSS camera engine (`:target` and `:has()`) to create a Prezi-style zooming presentation.

## Features

- **Zero JavaScript**: The final presentation is a single `.svg` file powered entirely by CSS transforms and pseudo-classes.
- **Fractal Zoom**: Nest diagrams infinitely. Clicking a node zooms the camera seamlessly into the child diagram.
- **Mermaid Native**: Write your presentations as code using standard Mermaid syntax.
- **Highly Portable**: Embed the SVG anywhere—no external dependencies or runtimes required to view.

## Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/kassandra.git
cd kassandra


# Install dependencies
npm install

# Build the CLI
npm run build

# (Optional) Link globally to use the `kassandra` command anywhere
npm link
```

## Usage (Current Example)

Use the existing diagrams in `./test-diagrams`:

From the project root, run:

```bash
npm install
npm run build
./bin/run.js build ./test-diagrams -o final.svg -r main
```

This generates `final.svg` in the root of the project.

On restricted Linux hosts where Chrome cannot start its sandbox, pass Puppeteer launch options with `-p`:

```bash
./bin/run.js build ./test-diagrams -o final.svg -r main -p puppeteer-config.json
```

To preview it in a local server on port 3000:

```bash
npx --yes serve -l 3000 .
```

Then open:

- `http://localhost:3000/final.svg` (generated presentation)
- `http://localhost:3000/` (root files, including `index.html`)

## Development

```bash
npm run dev
```

This builds the `test-diagrams` presentation, serves it at `http://localhost:3000/` and watches the `.mmd` files. On every save it re-renders only the diagrams that changed (in one warm headless Chrome) and live-reloads the browser at the current zoom position; a failed build shows a red banner and keeps the last good presentation. Edits under `src/` restart it.

The script passes `-p puppeteer-config.json` (Chrome without its sandbox, for restricted Linux hosts). To use another input directory, port or output file, run the entry directly, e.g. `npx tsx watch src/interface/dev/main.ts ./my-diagrams -r main --port 3001 -o final.svg`.

## How it Works

Kassandra renders your Mermaid diagrams headlessly, parses the resulting SVGs, and calculates the exact bounding boxes of your nodes. It then injects the child SVGs directly into the parent nodes and generates dynamic CSS rules. When you click a link, the URL hash changes (e.g., `#diagram-auth`), triggering a CSS `:target` selector that translates and scales the viewport to perfectly frame the child diagram.
