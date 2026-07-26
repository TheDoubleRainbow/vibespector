# vibespector — implementation plan

Living roadmap. Milestones 0–3 are done; everything below them is the work
remaining. Written to be picked up cold, so it repeats context rather than
assuming it.

---

## 1. What the tool is

A zero-config CLI. Run `npx vibespector` in a React/Next repo → it statically
analyzes the project, writes a snapshot, boots a local server, opens a Svelte UI.
No account, no cloud, no config file required.

Three questions the UI answers:

| Mode            | Question                                                        | Sources                        |
| --------------- | --------------------------------------------------------------- | ------------------------------ |
| **Overview**    | What is this codebase, how do modules relate?                   | skott graph + ts-morph symbols |
| **Dead code**   | What can I safely delete?                                       | skott unused + knip exports    |
| **Uncommitted** | What did my diff touch, and what is downstream of it?           | git diff × graph reachability  |

The third mode is the differentiator. Dependency-graph viewers are a crowded
space; "here is your diff projected onto the architecture, and here is everything
downstream" is not.

### Scope

- **Target projects: React and Next only** for v1, behind a framework adapter
  interface so Svelte/Vue can be added later without touching the pipeline.
- **This is a learning vehicle first, a tool second.** That is why the Python
  sidecar lands at milestone 5 rather than last, and why the graph renderer is
  hand-built (SVG + GSAP) instead of delegating to Cytoscape. Analysis stays on
  proven libraries — that is where correctness matters and custom code buys
  nothing.

---

## 2. Status

| # | Milestone                                     | State    |
| - | --------------------------------------------- | -------- |
| 0 | Workspace, snapshot contract, fixtures        | **done** |
| 1 | `core` stages 01–02: skott → snapshot         | **done** |
| 2 | `cli` scan/serve + UI shell (tree view)       | **done** |
| 3 | elkjs layout + SVG graph renderer + GSAP      | **done** |
| 4 | React/Next adapters + detail drawer           | next     |
| 5 | Python deep-analysis sidecar                  | pending  |
| 6 | Dead-code mode                                | pending  |
| 7 | Diff mode + GSAP Flip transitions             | pending  |
| 8 | Cache, watch mode, live update                | pending  |
| 9 | Polish and publish                            | pending  |

Do not reorder 6–9 ahead of 1–5. A tool that renders the graph well and does
nothing else is already worth using; a tool with ten half-working analyses is not.

---

## 3. Repo layout

`✓` exists, everything else is planned.

```
vibespector/
├─ package.json  pnpm-workspace.yaml  tsconfig.base.json  .npmrc      ✓
├─ scripts/clean.mjs  scripts/check-fixtures.mjs                      ✓
│
├─ packages/schema/          the Snapshot contract (zod)              ✓
├─ packages/core/            analysis engine                          ✓
│  └─ src/
│     ├─ index.ts            analyze(options): Promise<Snapshot>      ✓
│     ├─ options.ts          AnalyzeOptions, defaults, config loading ✓
│     ├─ context.ts          AnalysisContext: root, pkgJson, tsconfig, files ✓
│     ├─ pipeline.ts         runs stages; per-stage timing + error isolation ✓
│     ├─ stages/
│     │  ├─ 01-discover.ts   root/workspace detection, tsconfig paths, file list ✓
│     │  ├─ 02-graph.ts      skott + local TS parse -> nodes + edges  ✓
│     │  ├─ 03-framework.ts  adapter detect -> classify, entrypoints, ignores
│     │  ├─ 04-symbols.ts    ts-morph: exports, props, leading comments
│     │  ├─ 05-deadcode.ts   knip + skott unused, minus adapter ignores
│     │  ├─ 06-git.ts        simple-git: diff, churn, co-change
│     │  ├─ 07-metrics.ts    graphology: degree, pagerank (JS fallback)
│     │  ├─ 08-layout.ts     elkjs layered -> {x,y} per node          ✓
│     │  └─ 09-deep.ts       optional python sidecar, overrides 07 when present
│     ├─ adapters/
│     │  ├─ types.ts         FrameworkAdapter interface  ← the extension point
│     │  ├─ registry.ts      detect all, sort by confidence, compose
│     │  ├─ generic/         no-framework fallback
│     │  ├─ react/           detect, components, props, classify
│     │  └─ next/            detect, routes, directives, ignore
│     ├─ cache/              node_modules/.cache/vibespector
│     └─ util/               fs, tsconfig, imports, resolve, workspaces ✓
│
├─ packages/cli/             the published `vibespector` bin          ✓
│  └─ src/
│     ├─ main.ts             arg parsing + dispatch                   ✓
│     ├─ commands/           scan, serve, json, doctor                ✓
│     ├─ server/             http + /api (ws arrives with M8)         ✓
│     ├─ watch.ts            chokidar -> dirty subgraph -> ws broadcast
│     └─ term/               spinner, terminal report                 ✓
│
├─ packages/py-bridge/       spawns python3, stdin/stdout JSON
│
├─ apps/ui/                  Svelte 5 + Vite SPA -> static, embedded in cli ✓
│  └─ src/
│     ├─ lib/state/          runes in .svelte.ts: snapshot, view; url.ts pure ✓
│     ├─ lib/                tree.ts, filter.ts, degrees.ts — pure, tested ✓
│     ├─ lib/graph/          derive.ts, viewport.ts, palette.ts — pure    ✓
│     │                      collapse.ts
│     ├─ lib/motion/         gsap.ts, camera.ts, reveal.ts               ✓
│     │                      flip.ts
│     └─ lib/components/     TopBar, SearchBar, FolderChips, TreeView,   ✓
│                            IssueList, StageBanner, EmptyState          ✓
│                            GraphCanvas, GraphNode, GraphEdge           ✓
│                            DetailDrawer, PropsTable, DiffPanel
│
├─ py/vibespector_deep/      clusters, centrality, cycles, layout (networkx)
└─ fixtures/                 analysis targets + hand-written expected.json    ✓
```

**The load-bearing boundary:** `core` never touches the UI, the UI never touches
a filesystem, and they exchange only a versioned `Snapshot`. `vibespector json`
in CI, snapshot-vs-snapshot diffing across commits, and rewriting either half
independently all fall out of holding that line.

---

## 4. Milestones

### M1 — `core` stages 01–02: skott → snapshot — **done**

Produces a schema-valid snapshot for all three fixtures from the module graph
alone. No framework knowledge, no symbols, no git. Node ids, edge sets, edge
kinds and specifiers match the oracles exactly; `kind` and `runtime` stay
`unknown` until the adapters land in M4.

#### Answers to the questions this milestone was asked

**Does skott include `next.config.mjs` in cwd mode?** Yes — it walks 18 files
for `next-app-router`, exactly the oracle's set. That also settles the open
question about config files: they are nodes, and `vite.config.ts` in
`react-vite-spa` is too.

**Does it distinguish `import type` from a value import?** No, and it cannot be
made to. `dependencyTracking.typeOnly` is an include/exclude switch, not a
label; skott's graph is bare adjacency with no edge kind and no specifier text.

**Does it resolve `workspace:*` specifiers to files?** No. `@fixture/core` and
`@fixture/ui` arrive as third-party dependencies.

**And one nobody asked, which mattered more than any of them:** skott did not
apply `compilerOptions.paths` for either fixture that declares an alias.
`@/components/Card` and `~/App` both came back as third-party packages, which
would have deleted most of the edges in both React fixtures.

So `02-graph` runs two engines. skott owns the walk and module resolution —
including the TypeScript ESM habit of writing `./user.js` to mean `user.ts`,
which it gets right. A local `ts.createSourceFile` pass owns edge *meaning*:
specifier text, `type-only` / `dynamic-import` / `require`, and resolution of
aliases and workspace names. The two are unioned, so an adjacency skott found
that the local pass missed still becomes an edge — under-labelled rather than
absent. Reclassification does **not** wait for `04-symbols`; the kind is known
at parse time and carrying wrong edges through two stages helps nobody.

### M2 — `cli` scan/serve + UI shell — **done**

- `vibespector scan` → `.vibespector/snapshot.json`; `serve` → static UI + API;
  `json` → stdout for CI; `doctor` → environment report. Flags the documented
  surface promises but no milestone has built — `--watch`, `--deep`, `--mode`
  and friends — are rejected by name with the milestone they arrive in, rather
  than silently accepted.
- Svelte 5 + Vite + Tailwind 4 + daisyUI. TopBar mode tabs, SearchBar,
  auto-derived FolderChips, TreeView, IssueList, EmptyState, plus a banner for
  stages that failed. 41 kB gzipped, against the ~1 MB budget in §7.
- URL-encoded state. Mode and selection `pushState`; query and folder toggles
  `replaceState`, so eight keystrokes do not become eight history entries.

Dogfooding the CLI against this repo immediately produced two false
`unresolved-import` findings — `./app.css` and `./App.svelte`. Both are correct
code the graph has no node for, so first-party specifiers with a non-module
extension are now ignored rather than reported. An extensionless specifier that
resolves to nothing is still a finding, because that one is a real broken
import.

### M3 — layout + graph renderer + GSAP — **done**

- `08-layout.ts`: elkjs `layered`, coordinates shipped in the snapshot. Node
  width comes from the filename, height from a log-scaled import count, so the
  layout reserves the space the renderer actually needs.
- `GraphCanvas.svelte`: SVG, drag to pan, wheel zoom anchored on the cursor,
  `+`/`-`/`0` from the keyboard, viewport culling with a 400-unit margin.
- `lib/graph/`: `derive.ts` (snapshot + filters → what gets drawn), `viewport.ts`
  (camera maths), `palette.ts`. All pure, all unit-tested with no component and
  no browser in sight.
- `lib/motion/`: one GSAP import site, entrance staggered by folder, camera
  tweens, and a reduced-motion switch that collapses every duration to zero
  rather than branching to a second, untested code path.
- `--max-nodes` (default 1500) caps the *drawing*, not the analysis. Over budget,
  the best-connected modules keep their positions and the rest are simply absent
  from `layout.nodes` — which the schema already allowed for and the UI now says
  out loud.

Renderer and GSAP are a lazily-imported chunk: 32 kB gzipped against a 42 kB
shell, so the tree is usable before the graph has arrived.

#### Answers to the questions this milestone was asked

**Is ELK deterministic enough to promise "the same picture every time"?** Not by
default — its tie-breaks fall back to internal iteration order. With
`considerModelOrder`, `GREEDY_MODEL_ORDER` cycle-breaking and a node list sorted
by folder, it is, and a test asserts two runs produce byte-identical
coordinates. Sorting by folder buys a second thing for free: files from one
directory come out adjacent inside a layer.

**Does `elk.aspectRatio` fix a graph three times wider than it is tall?** No. It
governs how the disconnected components are packed around the main one, and this
repo's width is set by its widest layer. Forcing a tall aspect moved the width by
8% and the height not at all, so the option is documented as absent rather than
left in doing nothing. Width is a fact about the codebase; the answers to it are
filtering and zoom.

**And the one that only showed up on screen:** the camera was framing
`layout.bounds`. Filter a hundred modules down to four and those four are still
scattered across a canvas three thousand units wide — the graph appeared not to
react to the search box at all. The camera now frames the extent of the *visible*
nodes and tweens between framings, so you can see where the survivors were.
Selecting a node pans only when it is off screen, because moving the world under
someone who just clicked something they could already see is its own kind of
wrong.

**Done:** the largest fixture lays out in ~20 ms and this repo's 102 modules in
~110 ms, against a 2 s budget.

### M4 — React/Next adapters + detail drawer

The milestone that makes the tool Next-aware.

- `adapters/types.ts` — see §5. Everything framework-specific goes through it.
- `next/routes.ts`: App Router (`page`, `layout`, `route`, `loading`, `error`,
  `not-found`, `template`, `default`), Pages Router, `middleware`,
  `instrumentation`. All are implicit entrypoints.
- `next/directives.ts`: `'use client'` / `'use server'` detection, propagated
  transitively down the import graph to fill `runtime`.
- `react/props.ts`: direct interface / type-literal props, plus the
  `FC<Props>` generic form. Everything else reports `unresolved` honestly.
- `DetailDrawer.svelte` + `PropsTable.svelte`: the card from the original sketch —
  filename, leading comment, props, imports and imported-by.

**Done when** every `nodes` and `props` assertion in the three oracles passes,
and the graph can be coloured by the client/server boundary.

### M5 — Python deep-analysis sidecar

Optional, `--deep`, with a JS fallback that must always work.

- `py/vibespector_deep/`: Louvain community detection (architectural clusters
  that disagree with the folder tree — the genuinely novel output), PageRank and
  betweenness, minimum-feedback-arc-set ("cut these 3 edges, 14 cycles vanish"),
  graphviz `sfdp` layout for very large graphs.
- `packages/py-bridge`: detect `python3` + venv, one-shot stdin/stdout JSON. No
  HTTP, no long-lived process.
- `vibespector doctor` reports whether the sidecar is available and how to enable it.

**Done when** both the `--deep` path and the fallback path produce valid
snapshots, and clusters render as `Group`s in the UI.

### M6 — Dead-code mode

- `05-deadcode.ts`: knip programmatic API for unused exports, skott for unused
  files and dependencies, minus each adapter's `deadCodeIgnores`.
- Every finding carries a `reason` string rendered verbatim.
- Dismissals persist to `.vibespector/dismissed.json`.

**Done when** the `next-app-router` fixture produces zero false positives —
specifically, nothing in any fixture's `mustNotFlag` list appears.

### M7 — Diff mode + GSAP Flip

The differentiator.

- `06-git.ts`: working-tree diff, `--since <ref>`, per-file churn, co-change pairs.
- Blast radius: transitive dependents of changed files, excluding `type-only`
  edges and treating `server-action` edges as RPC rather than bundle deps.
- `motion/flip.ts`: nodes morph between overview and filtered positions instead
  of popping, so you can *see* which nodes survived the filter.

**Done when** switching modes animates rather than re-renders, and the blast
radius of a fixture edit is correct.

### M8 — Cache, watch, live update

- `cache/`: keyed on file mtime + size + engine versions, stored under
  `node_modules/.cache/vibespector`. Warm re-runs near-instant.
- `--watch`: chokidar → re-analyze only the dirty subgraph → WebSocket broadcast.

**Done when** saving a file updates the graph in place without a reload.

### M9 — Polish and publish

README with GIFs, `--json` CI mode documented, bundle under ~1MB gzipped,
`npm publish` as `vibespector` (name confirmed free).

**Carried from M2:** `apps/ui` is a private workspace package, and the CLI finds
its build through `@vibespector/ui`'s own module URL. That works from a pnpm
symlink; it will not survive `npm publish` of the CLI alone. Either publish the
UI package too, or have the CLI's build copy `apps/ui/dist` into its own `dist/`
and resolve from there. Decide before the first publish, not after.

---

## 5. The adapter interface

The single most important design decision for future extensibility. Later
frameworks become `adapters/svelte/`, or external `vibespector-adapter-*`
packages resolved from config, without the pipeline changing.

```ts
export interface FrameworkAdapter {
  id: string;                                    // 'react' | 'next' | 'svelte'
  extends?: string;                              // 'next' extends 'react'
  detect(ctx: AnalysisContext): Promise<number>; // confidence 0..1

  /** Files reachable by convention, not by import. Never flagged unused. */
  entryPoints(ctx): Promise<EntryPoint[]>;

  /** Globs excluded from dead-code, each with a reason shown in the UI. */
  deadCodeIgnores(ctx): Promise<IgnoreRule[]>;

  /** Per-file classification driving node colour and shape. */
  classify(file: FileRef, sf: SourceFile): NodeKind;

  /** Framework-aware metadata: props, directives, hooks used. */
  enrich(file: FileRef, sf: SourceFile): Partial<GraphNode>;

  knipOverrides?(ctx): Partial<KnipConfig>;
}
```

---

## 6. Decisions already made

| Decision | Why |
| -------- | --- |
| Name `vibespector` | Free on npm; `vibe-inspector` is taken. |
| React/Next only in v1 | Keeps `04-symbols` tractable; adapters make it extensible. |
| Plain Svelte + Vite, not SvelteKit | SPA with static output, nothing to embed in the CLI. SvelteKit buys routing we do not need. |
| TypeScript pinned to `~5.9` | skott depends on `typescript@^5.9`. Blocks TS 7 until that lands upstream. |
| pnpm pinned as a root devDependency | `corepack enable` needs admin here, and the corepack shim is invisible to child processes, so `pnpm -r` inside a script fails without a local copy. |
| `kind` and `runtime` are separate fields | Independent visual channels (hue vs. saturation) instead of a combinatorial palette. |
| `server-action` added to `NodeKind` | Surfaced by the Next fixture; `app/actions.ts` is neither `util` nor `api-route`. Free to fix before the schema had consumers. |
| `Issue.reason` is required | A dead-code finding that cannot explain itself gets ignored after the first false positive. |
| Layout is server-side and deterministic | The graph must look identical every visit, and nothing should compete with GSAP for control of node positions. |
| `derive.ts` is pure and unit-tested | Filtering logic separated from rendering is the difference between a debuggable graph UI and an undebuggable one. |
| Node ≥ 20, ESM only | No dual-format build. |
| Edge kinds come from our own TS parse, not skott | skott reports bare adjacency. Without a local parse there is no `type-only`, no `dynamic-import` and no specifier text — see M1. |
| Alias and workspace resolution are ours too | skott resolved neither in any fixture that has them, and between them they are most of the edges in a real Next or monorepo project. |
| `.mts` / `.cts` are not walked | skott validates `fileExtensions` against a fixed enum that excludes them. Listing them anyway would only make `01-discover` claim files `02-graph` can never turn into nodes. |
| First-party non-module imports are ignored, not flagged | `import "./app.css"` is correct code with no node to point at. Reporting it is a false positive in the first ten seconds against any real project. |
| The server binds loopback by default | It hands out a complete map of the source tree. That does not go on a shared network without being asked. |
| URL bootstrapping is not an effect | Assigning to a `$state` proxy property reads it first, so an effect that seeds state from the URL subscribes to everything it writes and then reverts the user's next click. |
| `--max-nodes` caps the drawing, not the analysis | Every file stays in the snapshot, the tree and every later report. Only `layout.nodes` is truncated, which the schema already described as "nodes absent from this map are not positioned". |
| Reduced motion is a zero duration, not a branch | GSAP still applies the end values, so the accessible path is the same code path that already works rather than a second one nobody tests. |
| The camera frames the visible extent, not the layout | Framing the layout makes a filter look broken: the four surviving nodes are somewhere in a canvas three thousand units wide. |
| One pointer listener on the canvas, not one per node | A thousand `<g>` elements with click handlers need a thousand roles, tab stops and key handlers to be honest about being buttons. The tree beside the graph is the keyboard path to the same selection. |
| Edge culling needs edge bounding boxes | Without one, panning a large graph re-renders every path in the project to draw the dozen on screen. The bezier's control points bound it, so no sampling is required. |

---

## 7. Known risks

1. **Server actions and RSC create import edges that are not runtime edges.** A
   client component importing a `'use server'` function is an RPC. Modelled as a
   distinct `EdgeKind`; if blast-radius maths ignores that, diff mode lies.
2. **`ComponentProps<typeof X>`, spreads, HOCs, generics.** v1 extracts direct
   interface / type-literal / `FC<Props>` forms only. Do not let M4 become a
   compiler-API rabbit hole — report `unresolved` and move on.
3. **Next convention files are the entire dead-code story.** Get `next/routes.ts`
   right before shipping M6 or the feature is noise.
4. **Graph legibility at scale.** 3000 nodes of spaghetti is a beautiful useless
   hairball. Partly addressed at M3: node height is import-count-scaled,
   `--max-nodes` keeps the best-connected 1500, and filtering re-frames the
   camera. Folder collapsing (`lib/graph/collapse.ts`) is still owed, and it is
   the one that matters most on a genuinely large repo.
5. **Bundle size.** GSAP + Svelte + Tailwind + renderer, all inlined into the npm
   package. Budget ~1MB gzipped; lazy-load the canvas renderer. At M3: 86 kB
   gzipped total, of which 32 kB is the lazily-loaded graph chunk.
6. **Monorepo and alias resolution** is where real repos break tools. The
   `messy-monorepo` fixture exists to catch it early.

---

## 8. Open questions carried from the fixtures

Recorded in each `fixtures/*/expected.json` under `openQuestions`; repeated here
so they are not lost:

- **Unused type exports.** `UserRole`, `ButtonProps`, `CardProps` are
  deliberately absent from expected `unusedExports`. Types co-located with a used
  component are idiomatic public API and flagging them by default is noise.
  Decide at M6 whether they deserve a separate lower-severity issue type.
- ~~**Config files in the graph.**~~ **Settled at M1.** skott does include
  `next.config.mjs` in cwd mode, the assertion holds, and config files are
  nodes. `vite.config.ts` is one too.
- **Alias drift.** `react-vite-spa` declares `~` in both tsconfig paths and
  `vite.config.ts`. v1 reads tsconfig only; a vite-only alias should surface as an
  `unresolved-import` issue rather than a silently missing edge. Half-settled at
  M1: aliases resolve from tsconfig, and a bare alias that resolves to nothing
  does report `unresolved-import`. Whether to *also* read vite/webpack aliases
  is still open.
- **Duplicate re-export findings.** `renderBadge` is unused at both its
  declaration and the barrel re-export. Analysis should surface both (two lines to
  delete); whether the UI collapses them is a presentation call.

---

## 9. CLI surface (target)

```
vibespector                      # scan cwd -> serve -> open browser
vibespector scan [dir]           # analyze only -> .vibespector/snapshot.json
vibespector serve [snapshot]     # UI against an existing snapshot
vibespector json [dir]           # stdout JSON for CI
vibespector doctor               # env check: node, git, tsconfig, python sidecar
```

Flags: `--mode overview|dead|diff` · `--since <ref>` · `--deep` · `--watch` ·
`--port` · `--no-open` · `--no-cache` · `--max-nodes`
