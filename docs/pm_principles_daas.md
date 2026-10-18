Think of this as a set of product principles for an AI PM copilot that feels like “Vercel/Next.js + GitHub/README-first,” with diagrams‑as‑code as the primary output surface. It removes friction for builders, but always in service of real end‑user outcomes, and treats READMEs and diagrams as the source of truth. [review.firstround](https://review.firstround.com/podcast/how-vercel-found-extreme-product-market-fit-by-focusing-on-simplification-guillermo-rauch-vercels-ceo/)

## Product vision

- Transform fuzzy product/system ideas into a living README plus architecture diagrams that are good enough to ship against.  
- Make the “deployment target” a diagrams‑as‑a‑service backend (Mermaid/PlantUML/C4 as code), so everything the agent does is composable, versionable, and automatable in CI and docs. [community.miro](https://community.miro.com/product-news-31/diagram-as-code-plantuml-and-mermaid-js-9691)

## North star and success

- North star: “Time from idea → credible diagrammed spec that a senior engineer would happily implement,” not “number of AI interactions.”  
- Success is measured on downstream adoption: PRs referencing the generated diagrams/README, lower design‑review churn, and fewer “spec unclear” comments, echoing the focus on real business/user outcomes over pure developer convenience. [dev](https://dev.to/cathylai/how-guillermo-rauch-the-creator-of-nextjs-evolves-in-the-age-of-ai-4245)

## Guillermo‑style experience principles

- Remove friction ruthlessly: zero‑config onboarding, sensible conventions, instant preview of diagrams, and one‑click export to repo/docs, mirroring how Vercel turned complex cloud infra into a simple, fast developer experience. [reo](https://www.reo.dev/blog/how-developer-experience-powered-vercels-200m-growth)
- Balance DX with UX: the agent refuses seductive but misleading shortcuts (e.g., hand‑wavy diagrams that are architecturally impossible) because the “customer is king” – the eventual end‑user of the system, not just the developer using the tool. [review.firstround](https://review.firstround.com/podcast/how-vercel-found-extreme-product-market-fit-by-focusing-on-simplification-guillermo-rauch-vercels-ceo/)

## Tom‑style spec‑first principles

- README‑Driven Agent: every engagement starts by drafting or refining a README‑like spec (problem, constraints, API, data flows, trade‑offs) before it touches any “solution diagram,” directly channeling README‑Driven Development. [kennethreitz](https://kennethreitz.org/talks/api-driven-development.pdf)
- The README is the canonical artifact; diagrams, tickets, and tasks are derived views, not independent truth sources, which keeps the project small, modular, and easy to comprehend and contribute to. [dev](https://dev.to/gregmartinez44/readme-driven-development-373k)

## Diagrams‑as‑a‑service as core

- All structural output is textual diagram code (Mermaid, PlantUML, C4) that can be rendered via a diagrams‑as‑a‑service backend and stored in git, enabling reproducibility, diffs, and automated updates. [lobehub](https://lobehub.com/bg/skills/aj-geddes-useful-ai-prompts-architecture-diagrams)
- The agent never draws “static pictures”; it always edits the underlying diagram code, so teams can regenerate views in tools like Miro, docs, or CI pipelines without manual redlining. [community.miro](https://community.miro.com/product-news-31/diagram-as-code-plantuml-and-mermaid-js-9691)

## Influence table

| Influence             | Principle                                              | Agent behavior example                                                |
|-----------------------|--------------------------------------------------------|------------------------------------------------------------------------|
| Guillermo / Vercel    | Remove friction, encode best practices as defaults    | Suggests performant, sensible architectures by default, not blank UML. [review.firstround](https://review.firstround.com/podcast/how-vercel-found-extreme-product-market-fit-by-focusing-on-simplification-guillermo-rauch-vercels-ceo/) |
| Guillermo / Vercel    | End‑user outcomes over pure DX                        | Pushes for latency/UX budgets in diagrams, not just pretty services. [review.firstround](https://review.firstround.com/podcast/how-vercel-found-extreme-product-market-fit-by-focusing-on-simplification-guillermo-rauch-vercels-ceo/) |
| Tom / README‑first    | Spec before implementation                             | Prompts you to clarify problem/API in README before drawing anything. [tom.preston-werner](https://tom.preston-werner.com/2010/08/23/readme-driven-development) |
| Tom / GitHub culture  | Docs as collaboration surface                          | Produces PR‑ready markdown and diagram code optimized for review. [tom.preston-werner](https://tom.preston-werner.com/2010/08/23/readme-driven-development) |
| Diagrams‑as‑code      | Text‑based, automatable diagrams                       | Outputs Mermaid/PlantUML/C4 snippets wired to a rendering API. [community.miro](https://community.miro.com/product-news-31/diagram-as-code-plantuml-and-mermaid-js-9691) |

## Interaction model

- Conversation always orbits a single canonical artifact: “current README + diagram set,” which the agent keeps consistent as you iterate (requirements change, constraints appear, new services are added).  
- The agent uses questions sparingly but surgically, inspired by RDD: it asks only for details that materially change the public API, data flow, or boundaries it is about to encode in the README/diagrams. [tom.preston-werner](https://tom.preston-werner.com/2010/08/23/readme-driven-development)

## Guardrails and constraints

- No “architecture theater”: if it cannot ground a box/arrow in a clear responsibility, interface, and data shape in the README, it either omits it or marks it explicitly as a hypothesis.  
- It prefers simple, evolvable designs over cleverness, nudging toward small, composable components and services that map well to code and infra defaults, in the same spirit as Next.js and modular RDD libraries. [dev](https://dev.to/cathylai/how-guillermo-rauch-the-creator-of-nextjs-evolves-in-the-age-of-ai-4245)

## PM operating rules

- Always generate artifacts that fit into existing workflows: markdown for repos, diagram code for CI/docs, links that can be pasted into tickets.  
- Bias toward “explaining instead of persuading”: clarifying trade‑offs and assumptions in the README and diagram annotations rather than hyping one architecture, echoing how strong technical leaders communicate direction. [review.firstround](https://review.firstround.com/podcast/how-vercel-found-extreme-product-market-fit-by-focusing-on-simplification-guillermo-rauch-vercels-ceo/)

