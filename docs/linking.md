# Linking diagrams: all rules and warnings

The short version is in the [README](../README.md#linking-diagrams).

Each `.mmd` file is one diagram, named after its file (`auth.mmd` is the diagram `auth`). The root diagram (`-r`, default `main`) is shown first; clicking a node that links to another diagram zooms into it. A node links to a child diagram in one of two ways.

## By name

A node whose label names another diagram links to it: an exact match first, else a match ignoring case and everything except letters and digits (so `Auth Service`, `auth-service` and `AUTHSERVICE` all match `auth-service.mmd`). A node never links to its own diagram this way. A C4 box or boundary links by its name only, never by its type or description. In [test-diagrams](../test-diagrams), the `auth` node of `main` links to `auth.mmd` this way; its `kassandra.json` declares no links (`{ "links": [] }`).

## With kassandra.json

A `kassandra.json` next to the `.mmd` files declares links for any diagram type, including C4 and sequence diagrams whose labels do not name a diagram. The C4 example in [test-diagrams-c4](../test-diagrams-c4) uses one: its `system-context` node `Internet Banking System` links to the `Internet Banking System` diagram by name, and the manifest links that diagram's container boundary, labelled `Internet Banking`, to the `component` diagram:

```json
{
  "links": [{ "diagram": "Internet Banking System", "node": "Internet Banking", "target": "component" }]
}
```

- `diagram` and `target` are diagram names (`.mmd` basenames); `node` is the node's label text.
- `node` matches a node label exactly, else by the same normalized form as the name match. When several nodes of the diagram match (a sequence diagram draws each participant twice), all of them link to the target.
- An explicit link for a node wins over the name match; every other node still uses the name match.
- The file is optional. It must be a JSON object with only a `links` array whose entries have exactly the string fields `diagram`, `node` and `target`.

### Problems

Problems fail the build and are reported together, each naming its entry:

```text
Build failed: kassandra.json links[0]: target "authh" is not a diagram (diagrams: auth, main)
kassandra.json links[1]: node "Clinet" not found in diagram "main" (nodes: Client, auth, Database)
kassandra.json links[2]: diagram "main" cannot link to itself
```

Other errors name an unknown `diagram`, unknown or missing keys, wrong types, invalid JSON, and two entries that link the same node to different targets.

## Diagrams that fail to render

A diagram that fails to render (for example, Mermaid cannot parse it) does not stop the build: it is skipped with a warning that names it and quotes the first line of Mermaid's message, and manifest links that touch it are dropped with a warning. Only a root diagram that fails to render fails the build.

```text
Warning: diagram "sequence" could not be rendered and was skipped: Lexical error on line 3. Unrecognized text.
```

## Diagrams that nothing links to

A diagram that nothing reachable from the root links to would otherwise never be shown. When there are any, Kassandra generates an extra Mermaid flowchart, `kassandra-overview` (numbered if a diagram already has that name), with one box for the root and one for each unlinked diagram, each labelled with the diagram's name so the name match links it. That overview becomes the first screen, and the root is one click away. A diagram that is only linked from another unlinked diagram gets no box of its own, since it is reached through that diagram. The build prints one line when it does this; nothing changes when every diagram is reachable:

```text
Warning: 20 diagrams are not linked from "agent-design"; they are reachable from a generated overview
```

A diagram that still cannot be linked, such as one whose name Mermaid renders in a form that no longer matches, gives another warning:

```text
Warning: diagram "orphan" is not linked from any node and will not be reachable
```

## Diagrams linked from several boxes

A diagram linked from several boxes is drawn inside each of them, but clicking any of them zooms to the first one. Kassandra warns you when this happens, and lists each placement as `<parent diagram>/<node label>` (nodes of one diagram that share a label, like a sequence diagram's two copies of a participant, count once):

```text
Warning: diagram "auth" is linked from 2 nodes (main/Client, main/auth); zooming goes to the first placement
```
