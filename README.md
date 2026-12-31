# Kassandra

A Pure CSS, infinite-zoom presentation generator powered by Mermaid.js.

Kassandra takes a collection of Mermaid diagrams and compiles them into a **single, portable SVG file**. It uses a zero-JavaScript CSS camera engine (`:target` and `:has()`) to create a Prezi-style zooming presentation.

## Example

Click the `auth` node to zoom into the `auth` diagram:

![Kassandra example: main diagram with a zoomable auth node](examples/test-diagrams.svg)

A C4 example: click `Internet Banking System`, then its `Internet Banking` boundary. The diagrams are Mermaid's own Internet Banking C4 examples, credited in [test-diagrams-c4/NOTICE.md](test-diagrams-c4/NOTICE.md).

![Kassandra C4 example: system context with zoomable containers](examples/c4-banking.svg)

Open the files directly to compare: [test-diagrams.svg](examples/test-diagrams.svg), [c4-banking.svg](examples/c4-banking.svg).

More diagrams from real open-source projects are in [examples/real-world](examples/real-world/README.md). Those folders keep their own licenses and are not covered by Kassandra's MIT license.

Regenerate them after a change:

```bash
npm run build
./bin/run.js build ./test-diagrams -o examples/test-diagrams.svg -r main -p puppeteer-config.json
./bin/run.js build ./test-diagrams-c4 -o examples/c4-banking.svg -r system-context -p puppeteer-config.json
./bin/run.js build ./site/shop -o site/shop.svg -r shop -p puppeteer-config.json
```

## Features

- **Zero JavaScript**: The final presentation is a single `.svg` file powered entirely by CSS transforms and pseudo-classes.
- **Fractal Zoom**: Nest diagrams infinitely. Clicking a node zooms the camera seamlessly into the child diagram.
- **Mermaid Native**: Write your presentations as code using standard Mermaid syntax.
- **Highly Portable**: Embed the SVG anywhere—no external dependencies or runtimes required to view.

## Installation

You need [Node.js](https://nodejs.org) 22.13 or newer. The install also downloads its own copy of Chrome, which draws the diagrams while you build (on Linux that needs `unzip`), and [CodeGraph](https://github.com/colbymchenry/codegraph), about 300 MB, which reads code for `kassandra map`.

```bash
npm install -g kassandra
```

## Quick start

Make a folder called `diagrams` with two files. `main.mmd` is the first screen:

```mermaid
flowchart TD
    Client --> Auth
    Auth --> Database
```

`auth.mmd` is what you see after clicking the `Auth` box, because their names match:

```mermaid
sequenceDiagram
    User->>Server: Log in
    Server-->>User: Token
```

Build them into one file and open it in your browser:

```bash
kassandra build ./diagrams -o presentation.svg
```

If your first diagram isn't called `main`, name it with `-r`. `kassandra build --help` lists every option.

### If Chrome says "No usable sandbox"

Some Linux systems, including recent Ubuntu, stop Chrome from starting its sandbox. Save this as `puppeteer-config.json`:

```json
{ "args": ["--no-sandbox"] }
```

Then add `-p puppeteer-config.json` to the command. This turns off one of Chrome's protections, so only do it for diagrams you trust.

## Map your code

`kassandra map` draws the code in a folder: one diagram per folder, with a box for each file or folder in it and an arrow from each one to the ones it uses. Click a folder to zoom into it, a file to see its functions and classes, and a class to see its methods. A file or class with only one thing inside does not open.

```bash
kassandra map ./src
```

That writes `src.svg` in the current directory; `-o` picks another file, and `-p` works as it does for `build`. The folder must be in a git repository. Files that git ignores are left out, and so are `index` files that only re-export others.

A diagram never has more than 7 boxes, because people can only hold a few things in mind at a time. In a fuller folder, files that depend on each other share a box that you click to open, such as `cart +3`: the most used file and three others. Files with no arrows between them go in a box like `7 others`.

The code is read by [CodeGraph](https://github.com/colbymchenry/codegraph), which knows about 40 languages, from a temporary copy that is deleted afterwards. Nothing is added to your repository, and CodeGraph's telemetry is always off. Arrows that CodeGraph only guesses at are left out, so a few real ones can be missing.

Very large maps are slow to open: 250 diagrams take Chrome about 3 seconds, and 700 more than 40. `map` warns you above 300; map a smaller folder instead.

## Building from source

```bash
git clone https://github.com/HgSlv/kassandra.git
cd kassandra
npm install
npm run build
./bin/run.js build ./test-diagrams -o final.svg -r main
```

This builds the diagrams in `./test-diagrams` into `final.svg`. If Chrome cannot start its sandbox, add `-p puppeteer-config.json`; the file is already in the repository. Run `npm link` to use your copy as the `kassandra` command.

To see it embedded in a web page, run `npx --yes serve -l 3000 .` and open `http://localhost:3000/`.

## Linking diagrams

Each `.mmd` file is one diagram, named after its file (`auth.mmd` is the diagram `auth`). The root diagram (`-r`, default `main`) is shown first; clicking a node that links to another diagram zooms into it. A node links to a child diagram in one of two ways.

**Name match (convention).** A node whose label names another diagram links to it: an exact match first, else a match ignoring case and everything except letters and digits (so `Auth Service`, `auth-service` and `AUTHSERVICE` all match `auth-service.mmd`). A node never links to its own diagram this way. A C4 box or boundary links by its name only, never by its type or description. In `./test-diagrams`, the `auth` node of `main` links to `auth.mmd` this way; its `kassandra.json` declares no links (`{ "links": [] }`).

**Manifest (explicit).** A `kassandra.json` next to the `.mmd` files declares links for any diagram type, including C4 and sequence diagrams whose labels do not name a diagram. The C4 example in `./test-diagrams-c4` uses one: its `system-context` node `Internet Banking System` links to the `Internet Banking System` diagram by name, and the manifest links that diagram's container boundary, labelled `Internet Banking`, to the `component` diagram:

```json
{
  "links": [{ "diagram": "Internet Banking System", "node": "Internet Banking", "target": "component" }]
}
```

- `diagram` and `target` are diagram names (`.mmd` basenames); `node` is the node's label text.
- `node` matches a node label exactly, else by the same normalized form as the name match. When several nodes of the diagram match (a sequence diagram draws each participant twice), all of them link to the target.
- An explicit link for a node wins over the name match; every other node still uses the name match.
- The file is optional. It must be a JSON object with only a `links` array whose entries have exactly the string fields `diagram`, `node` and `target`.

Problems fail the build and are reported together, each naming its entry:

```text
Build failed: kassandra.json links[0]: target "authh" is not a diagram (diagrams: auth, main)
kassandra.json links[1]: node "Clinet" not found in diagram "main" (nodes: Client, auth, Database)
kassandra.json links[2]: diagram "main" cannot link to itself
```

Other errors name an unknown `diagram`, unknown or missing keys, wrong types, invalid JSON, and two entries that link the same node to different targets. A diagram that fails to render (for example, Mermaid cannot parse it) does not stop the build: it is skipped with a warning that names it and quotes the first line of Mermaid's message, and manifest links that touch it are dropped with a warning. Only a root diagram that fails to render fails the build.

```text
Warning: diagram "sequence" could not be rendered and was skipped: Lexical error on line 3. Unrecognized text.
```

**Generated overview.** A diagram that nothing reachable from the root links to would otherwise never be shown. When there are any, Kassandra generates an extra Mermaid flowchart, `kassandra-overview` (numbered if a diagram already has that name), with one box for the root and one for each unlinked diagram, each labelled with the diagram's name so the name match links it. That overview becomes the first screen, and the root is one click away. A diagram that is only linked from another unlinked diagram gets no box of its own, since it is reached through that diagram. The build prints one line when it does this; nothing changes when every diagram is reachable:

```text
Warning: 20 diagrams are not linked from "agent-design"; they are reachable from a generated overview
```

A diagram that still cannot be linked, such as one whose name Mermaid renders in a form that no longer matches, keeps the older warning:

```text
Warning: diagram "orphan" is not linked from any node and will not be reachable
```

A diagram linked from several nodes is drawn inside each of them, but the camera has one frame per diagram, so clicking any of those nodes zooms to the first placement. That also produces a warning, listing each placement as `<parent diagram>/<node label>` (nodes of one diagram that share a label, like a sequence diagram's two copies of a participant, count once):

```text
Warning: diagram "auth" is linked from 2 nodes (main/Client, main/auth); zooming goes to the first placement
```

## Layout

Mermaid's ELK layout can untangle arrows or stack a wide flowchart more readably. It is off by default. To try it on one flowchart, put this at the top of its `.mmd` file:

```yaml
---
config:
  layout: elk
---
```

If the file already starts with a `---` block, add the lines between the dashes to that block (under its `config:` key if it has one); a second block is a parse error.

Compare the result before keeping it. ELK can reorder boxes, even reversing numbered steps, and it repeats a subgraph and its boxes if the subgraph's ID is declared more than once.

## Development

```bash
npm run dev
```

This builds the `test-diagrams` presentation, serves it at `http://localhost:3000/` and watches the `.mmd` files. On every save it re-renders only the diagrams that changed (in one warm headless Chrome) and live-reloads the browser at the current zoom position; a failed build shows a red banner and keeps the last good presentation. Edits under `src/` restart it.

The script passes `-p puppeteer-config.json` (Chrome without its sandbox, for restricted Linux hosts). To use another input directory, port or output file, run the entry directly, e.g. `npx tsx watch src/entrypoints/dev-server/main.ts ./my-diagrams -r main --port 3001 -o final.svg`.

## Kassandra on itself

[docs/architecture.svg](docs/architecture.svg) is Kassandra's map of its own `src/`. `npm run map` draws it again, and `npm run check` runs that too.

## How it Works

Kassandra renders your Mermaid diagrams headlessly, parses the resulting SVGs, and calculates the exact bounding boxes of your nodes. It then places a copy of each child diagram, scaled down on its own white backdrop, inside every parent node that links to it. Zoomed out, that copy is transparent and ignores the mouse, so the node shows its own label (the middle node of `test-diagrams` reads "auth"). When you click the node, the URL hash changes (e.g., `#diagram-auth`), triggering CSS `:target` and `:has(:target)` selectors: the single camera translates and scales the whole presentation until the child fills the window, and as it flies the child diagram fades in over the node (its parents stay drawn, so deeper levels nest like a Zoomquilt, and the child's own links become clickable). Reset View flies back to the root while the child fades out quickly, so the node's label shows again. The camera works in a fixed 1200x800 design space that the SVG declares as its `viewBox`, so the browser scales the whole presentation uniformly to any window size or aspect ratio.
