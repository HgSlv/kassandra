## Plan: Kassandra - Pure CSS Fractal Mermaid CLI

## Current Development Workflow

- Start the dev loop from project root with `npm run dev`: it builds `test-diagrams`, serves it and rebuilds only changed diagrams on every `.mmd` save.
- Open `http://localhost:3000/` in the browser; it live-reloads at the current zoom position and shows build errors in a banner.
- To preview `index.html` with a generated `final.svg`, use `npx --yes serve -l 3000 .`.

Kassandra is a Node.js CLI tool built with `oclif` that compiles multiple Mermaid (`.mmd`) files into a single, infinitely scalable, interactive SVG. It uses Pure CSS (`:target` and `transform`) to create a Prezi-like zooming presentation without requiring embedded JavaScript, ensuring maximum portability across Markdown files and standard `<img>` tags.

**Steps**
1. **Project Initialization**: Run `npx oclif generate kassandra` in the workspace root. Install dependencies: `@mermaid-js/mermaid-cli`, `cheerio`, and `fs-extra`.
2. **CLI Command Setup**: Generate a `build` command (`src/commands/build.ts`) that accepts an input directory argument (containing `.mmd` files) and an `--output` flag.
3. **Mermaid Rendering Engine**: Create `src/utils/renderer.ts` to programmatically execute `mermaid-cli`, converting all `.mmd` files in the input directory into temporary SVG strings.
4. **SVG Parsing & Nesting**: Create `src/utils/compiler.ts` using `cheerio`. 
   - Parse the root SVG.
   - Find nodes whose text matches other diagram filenames.
   - Wrap matching nodes in `<a href="#diagram-name">`.
   - Inject the child diagram's `<g>` element inside the parent node, scaling it to fit the parent's bounding box.
5. **Pure CSS Camera Engine**: Create `src/utils/styles.ts`.
   - Calculate the absolute coordinates of every nested diagram.
   - Generate a `<style>` block with `#diagram-name:target ~ #camera { transform: translate(-X, -Y) scale(Z); }` for every zoomable node.
   - Add CSS transitions for smooth Prezi-style flying and opacity reveals.
6. **Assembly**: Combine the master `<svg>` wrapper, the generated `<style>` block, and the nested `<g>` elements. Write the final output to the specified file.

**Verification**
- Create a `test-diagrams` folder with `main.mmd` and `auth.mmd`.
- Run `bin/run build ./test-diagrams -o final.svg`.
- Open `final.svg` in a browser. Click the "auth" node in the main diagram and verify the camera smoothly zooms into it using only CSS, revealing the nested diagram.

**Decisions**
- **oclif over Commander**: Chosen for better scalability, structured command definitions, and built-in help generation.
- **Pure CSS over Embedded JS**: Chosen to guarantee the resulting SVG can be embedded anywhere (like GitHub READMEs or standard `<img>` tags) without triggering XSS security blocks, despite the added complexity of build-time coordinate math.