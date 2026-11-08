# Real-world examples

Mermaid diagrams written by public open-source projects, copied here unchanged to show Kassandra on diagrams it was not designed around.

**These folders are not covered by Kassandra's MIT license.** Each one keeps its project's own license, which is the license file inside it. `SOURCES.tsv` in each folder gives every diagram's exact source URL and pinned commit.

Build any set:

```bash
npm run build
./bin/run.js build "examples/real-world/<folder>" -o out.svg -r "<root>" -p puppeteer-config.json
```

| Folder                        | Project                                                                     | Commit       | License    | Diagrams | Root                       |
| ----------------------------- | --------------------------------------------------------------------------- | ------------ | ---------- | -------- | -------------------------- |
| `AhmadHassan-BTed__OpenHeart` | [AhmadHassan-BTed/OpenHeart](https://github.com/AhmadHassan-BTed/OpenHeart) | `2e81d2121a` | MIT        | 16       | `component`                |
| `apache__arrow-adbc`          | [apache/arrow-adbc](https://github.com/apache/arrow-adbc)                   | `2688edcdbf` | Apache-2.0 | 6        | `AdbcQuadrants`            |
| `cdklabs__cdk-nextjs`         | [cdklabs/cdk-nextjs](https://github.com/cdklabs/cdk-nextjs)                 | `b1af984dc6` | Apache-2.0 | 4        | `nextjs-global-containers` |
| `idolpx__meatloaf`            | [idolpx/meatloaf](https://github.com/idolpx/meatloaf)                       | `742326271e` | GPL-3.0    | 16       | `architecture`             |
| `mermaid-js__mermaid`         | [mermaid-js/mermaid](https://github.com/mermaid-js/mermaid)                 | `a0fd6b8cee` | MIT        | 6        | `flowchart-code-flow`      |
| `microsoft__semantic-kernel`  | [microsoft/semantic-kernel](https://github.com/microsoft/semantic-kernel)   | `df1cb33d0d` | MIT        | 22       | `agent-design`             |
| `openebs__mayastor`           | [openebs/mayastor](https://github.com/openebs/mayastor)                     | `30c707f0f8` | Apache-2.0 | 12       | `High-level overview`      |
| `rtenorioh__Press-Ticket`     | [rtenorioh/Press-Ticket](https://github.com/rtenorioh/Press-Ticket)         | `d9dff01234` | MIT        | 1        | `erd`                      |
| `zoriya__Kyoo`                | [zoriya/Kyoo](https://github.com/zoriya/Kyoo)                               | `9ce608efef` | GPL-3.0    | 8        | `Context Diagram for Kyoo` |
