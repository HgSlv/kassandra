# Kassandra

Turn a folder of code, or a folder of Mermaid diagrams, into one SVG you can zoom into. It opens in a browser and has no JavaScript.

[![Kassandra's own code as a zoomable map](https://raw.githubusercontent.com/HgSlv/kassandra/main/docs/architecture.svg)](https://hgslv.github.io/kassandra/map.svg)

This is Kassandra's map of its own code. [Open the live map](https://hgslv.github.io/kassandra/map.svg) and click `domain` to zoom in. There is more on [the website](https://hgslv.github.io/kassandra/).

## Quick start

You need [Node.js](https://nodejs.org) 22.13 or newer and about 1.5 GB of disk, mostly for Chrome, which draws the diagrams, and [CodeGraph](https://github.com/colbymchenry/codegraph), which reads your code. On Linux, install `unzip` first.

```bash
npm install -g --allow-scripts=puppeteer kassandra
kassandra map ./src
```

Open `src.svg` in your browser. The folder must be in a git repository. If Chrome does not start, see [Troubleshooting](#troubleshooting).

## Map your code

Each folder becomes a diagram: a box for each file or folder in it, and an arrow from each one to the ones it uses. Click a folder to zoom in, a file to see its functions and classes, and a class to see its methods. A file or class with only one thing inside does not open.

No diagram has more than 7 boxes, because people can only hold a few things in mind at a time. In a fuller folder, files that depend on each other share a box, such as `cart +3`: the most used file and three others. Files with no arrows between them go in a box like `7 others`.

Files that git ignores are left out, and so are `index` files that only re-export others. `-o` picks another output file.

CodeGraph knows about 40 languages. It reads a temporary copy that is deleted afterwards, so nothing is added to your repository, and its telemetry is always off. Arrows that it only guesses at are left out, so a few real ones can be missing.

Very large maps take a while to open: about 8 seconds in Chrome for 1,100 diagrams.

## Zoom through Mermaid diagrams

Make a folder called `diagrams` with two files. `main.mmd` is the first screen:

```text
flowchart TD
    Client --> Auth
    Auth --> Database
```

`auth.mmd` is what you see after clicking the `Auth` box, because their names match:

```text
sequenceDiagram
    User->>Server: Log in
    Server-->>User: Token
```

Build them into one file and open it in your browser:

```bash
kassandra build ./diagrams -o diagrams.svg
```

[See a similar one live](https://hgslv.github.io/kassandra/two-files.svg), built from [these two files](test-diagrams). `kassandra build --help` lists every option.

## Linking diagrams

Each `.mmd` file is one diagram, named after the file. The first screen is `main`, or the one you name with `-r`.

A box opens the diagram with the same name. Upper case, spaces and punctuation don't matter: `Auth Service` opens `auth-service.mmd`.

When the names differ, add a `kassandra.json` next to your diagrams:

```json
{
  "links": [
    {
      "diagram": "main",
      "node": "Log in",
      "target": "auth"
    }
  ]
}
```

`diagram` is where the box is, `node` is its label, and `target` is the diagram it opens.

If nothing links to a diagram, Kassandra adds an overview as the first screen, so that you can still reach it. See [all linking rules and warnings](docs/linking.md).

## ELK layout

Mermaid's ELK layout can untangle arrows or stack a wide flowchart more readably. It is off by default. To try it on one flowchart, put this at the top of its `.mmd` file:

```yaml
---
config:
  layout: elk
---
```

If the file already starts with a `---` block, add the lines between the dashes to that block (under its `config:` key if it has one); a second block is a parse error.

Compare the result before keeping it. ELK can reorder boxes, even reversing numbered steps, and it repeats a subgraph and its boxes if the subgraph's ID is declared more than once.

## Examples

Download an SVG and open it in your browser to zoom. GitHub's preview does not zoom.

- [Real projects](examples/real-world/README.md): diagrams from open-source projects.
- [Banking system](examples/c4-banking.svg): Mermaid's own C4 examples ([credit](test-diagrams-c4/NOTICE.md)).
- [Two files](examples/test-diagrams.svg): the smallest example.

## Troubleshooting

### "Could not find chrome-headless-shell"

From version 12, npm only downloads Chrome if you pass `--allow-scripts=puppeteer`. Run the install command again with it.

### "No usable sandbox"

Some Linux systems, including recent Ubuntu, stop Chrome from starting its sandbox. Save this as `puppeteer-config.json`:

```json
{ "args": ["--no-sandbox"] }
```

Then add `-p puppeteer-config.json` to `kassandra map` or `kassandra build`. This turns off one of Chrome's protections, so only do it for files you trust.

## How it works

Kassandra draws each diagram in a headless Chrome, then puts a small copy of each child diagram inside the box that links to it. Clicking the box zooms in until the child fills the window. That takes only CSS.

## Contributing

To build from source or preview your changes live, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). The diagrams in [examples/real-world](examples/real-world/README.md) keep their projects' own licenses.
