# vibespector — implementation plan

Living roadmap. Milestones 0–7 are done; everything below them is the work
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
| 4 | React/Next adapters + detail drawer           | **done** |
| 5 | Python deep-analysis sidecar                  | **done** |
| 6 | Dead-code mode                                | **done** |
| 7 | Diff mode + GSAP Flip transitions             | **done** |
| 8 | Cache, watch mode, live update                | next     |
| 9 | Polish and publish                            | pending  |

Do not reorder 8–9 ahead of the rest. A tool that renders the graph well and
does nothing else is already worth using; a tool with ten half-working analyses
is not.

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
│     │  ├─ 03-framework.ts  adapter detect -> classify, entrypoints, ignores ✓
│     │  ├─ 04-symbols.ts    ts-morph: exports, props, leading comments ✓
│     │  ├─ 05-deadcode.ts   knip unused, minus adapter ignores        ✓
│     │  ├─ 06-git.ts        simple-git: diff, churn, co-change        ✓
│     │  ├─ 07-metrics.ts    graphology: degree, pagerank, cycles      ✓
│     │  ├─ 08-layout.ts     elkjs layered -> {x,y} per node           ✓
│     │  └─ 09-deep.ts       optional python sidecar, overrides 07     ✓
│     ├─ adapters/                                                    ✓
│     │  ├─ types.ts         FrameworkAdapter interface  ← the extension point
│     │  ├─ registry.ts      detect all, sort by confidence, compose
│     │  ├─ conventions.ts   test/story/config/type — shared, framework-free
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
├─ packages/py-bridge/       spawns python3, stdin/stdout JSON         ✓
│
├─ apps/ui/                  Svelte 5 + Vite SPA -> static, embedded in cli ✓
│  └─ src/
│     ├─ lib/state/          runes in .svelte.ts: snapshot, view; url.ts pure ✓
│     ├─ lib/                tree.ts, filter.ts, degrees.ts — pure, tested ✓
│     │                      detail.ts, deadcode.ts, scope.ts          ✓
│     ├─ lib/graph/          derive.ts, viewport.ts, palette.ts — pure    ✓
│     │                      blast.ts — pure, tested                   ✓
│     │                      collapse.ts
│     ├─ lib/motion/         gsap.ts, camera.ts, reveal.ts, flip.ts     ✓
│     └─ lib/components/     TopBar, SearchBar, FolderChips, TreeView,   ✓
│                            IssueList, StageBanner, EmptyState          ✓
│                            GraphCanvas, GraphNode, GraphEdge           ✓
│                            DetailDrawer, PropsTable, DiffPanel         ✓
│                            ClusterChips, DeadCodeView                  ✓
│
├─ py/vibespector_deep/      clusters, centrality, cycle cuts (networkx) ✓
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

### M4 — React/Next adapters + detail drawer — **done**

The milestone that makes the tool Next-aware.

- `adapters/types.ts` — the extension point in §5. Everything framework-specific
  goes through it.
- `next/routes.ts`: App Router (`page`, `layout`, `route`, `loading`, `error`,
  `not-found`, `template`, `default`, `global-error`), Pages Router,
  `middleware`, `instrumentation`. All are implicit entrypoints.
- `next/directives.ts`: `'use client'` / `'use server'`, propagated transitively
  down the import graph to fill `runtime`.
- `react/props.ts`: direct interface / type-literal props, plus the `FC<Props>`
  generic form. Everything else reports `unresolved` honestly.
- `DetailDrawer.svelte` + `PropsTable.svelte`, backed by a pure `detail.ts`.

**Done:** every `nodes`, `entryPoints`, `edges` and `props` assertion in all
three oracles passes, including the exact entry-point reason strings, and the
graph can be coloured by the client/server boundary.

#### Answers to the questions this milestone was asked

**Can the adapter interface in §5 be used as written?** Almost. Two shapes had
to change, and both were forced by *composition* rather than by any framework:

- `classify` and `enrich` must be allowed to answer `undefined`, meaning "no
  opinion". With one adapter a `NodeKind` return is fine; with a chain, an
  adapter obliged to return something has to guess, and its guess outranks the
  adapter that actually knew. `generic` always answers, so the chain terminates.
- `refine` had to be added. The two most valuable Next facts — which modules run
  on the client, and which import edges are really RPCs — are properties of the
  whole graph. `'use client'` propagates transitively; no per-file hook can say
  that.

**How does runtime propagation terminate at a boundary?** By skipping the
boundary node entirely rather than by reaching it and stopping. A `'use client'`
module is both the end of the server graph *and* a root of the client one, so
"reached but not traversed" would quietly paint it as server code. The set of
directive-carrying modules is passed as `boundaries`, roots are seeded before
the guard applies, and a module reached by neither graph keeps `unknown` — it
runs nowhere, and calling it `server` because most code is would be inventing a
fact about dead code.

**Is ts-morph worth the dependency over the `ts.createSourceFile` pass `02-graph`
already has?** Yes, but only once. The JSDoc, declaration-lookup and type-node
walking in `04-symbols` are markedly shorter through ts-morph, and `03-framework`
needs the same trees to tell a type-only module from a util. So there is one
`SourceIndex`, created by `03-framework` and reused by `04-symbols`: parsing a
repository twice to answer two questions about the same syntax would be the most
expensive thing the pipeline does. No type checker is built and no modules are
resolved — everything both stages need is syntax.

**And the one that only showed up against the oracles:** `src/app/dashboard/
loading.tsx` is expected to be `kind: "layout"`, not a kind of its own. That is
right, and it settles a question the schema left open: `NodeKind` does not grow
a member per Next filename. `loading`, `error`, `not-found`, `template` and
`default` are all layout-shaped — they wrap or replace a page rather than being
one — and five near-identical colours in the legend would encode noise.

### M5 — Python deep-analysis sidecar — **done**

Optional, `--deep`, with a JS floor that always works.

- `07-metrics.ts` is that floor and always runs: degree, PageRank via
  graphology, and cycle detection over the runtime graph.
- `py/vibespector_deep/`: Louvain community detection, PageRank and betweenness,
  a greedy minimum-feedback-arc-set ("cut these 3 edges, 14 cycles vanish").
- `packages/py-bridge`: detects a project `.venv` before the system `python3`,
  one-shot stdin/stdout JSON, wall-clock timeout. No HTTP, no long-lived process.
- `vibespector doctor` probes the sidecar rather than guessing from a file.

**Done:** both the `--deep` path and the fallback path produce valid snapshots,
and clusters render as `Group`s the UI can filter by.

#### Answers to the questions this milestone was asked

**What does the sidecar actually need installed?** `networkx`, and nothing else
— which was not free. `nx.pagerank` requires scipy, and scipy plus numpy is a
far higher bar than networkx alone; on a machine without a compiler it is the
difference between `--deep` working and not. Betweenness, Louvain and cycle
enumeration all run on stock networkx, so PageRank is written out as twenty
lines of power iteration rather than making the other three pay for it.

**Are the clusters actually interesting, or do they just reproduce the folder
tree?** Interesting. Against `next-app-router` the largest community is
`src/lib + src/app` — it crosses the directory boundary, which is exactly the
output §1 claims is novel. Against `messy-monorepo` they land on the package
boundaries, which is the correct answer for a repo whose folders *are* its
architecture. Both are useful; only one is surprising, and the chip marks which.

**And the one that nearly shipped broken:** `python3 -m vibespector_deep` died
with a traceback on a machine without networkx — because `__init__.py` imported
`.analysis` eagerly, so the package failed to import before `__main__` could run
the code that exists specifically to report that situation. The import is now
deferred through a module `__getattr__`. Every failure the sidecar can have is
JSON on stdout with exit code 0, because the bridge has to tell "no interpreter"
from "no networkx" from "the analysis crashed", and a non-zero exit with a
traceback on stderr collapses all three.

**Done:** the largest fixture's deep pass costs ~250 ms including interpreter
start-up, against a 30 s ceiling.

### M6 — Dead-code mode — **done**

- `05-deadcode.ts`: knip's programmatic API for unused exports, files and
  dependencies, minus each adapter's `deadCodeIgnores`, entry points and
  `impliedDependencies`.
- Every finding carries a `reason` string, rendered verbatim.
- Dismissals persist to `.vibespector/dismissed.json`.

**Done:** every fixture's `mustNotFlag` list is asserted entry by entry, in its
own test file so a failure reads as what it is.

#### Answers to the questions this milestone was asked

**Does knip work against a project whose dependencies were never installed?**
Yes — which was the open risk, since the fixtures are deliberately never
installed. It finds `Orphan.tsx`, `Legacy.tsx`, all three unused exports in the
Next fixture and both halves of the barrel case in the monorepo. It logs a
plugin failure to `console.error` when it cannot load `vite.config.ts` and
carries on; that output is captured rather than left to interleave with our
spinner.

**Do unused *type* exports deserve their own issue type?** No — they deserve a
lower severity. §8 carried this from all three fixtures, and the answer is that
`UserRole` is reported as `unused-export` at `info` with confidence 0.6 and a
reason saying why. Suppressing them hides something occasionally worth knowing;
reporting them like a dead function is noise, because a type exported beside the
component it describes is idiomatic public API. Demoting keeps both properties,
and the oracles' `unusedExports` lists are asserted against *warnings* only.

**And the one the analyzer found in the oracle rather than the other way round:**
`messy-monorepo` expected four unused exports and there are five.
`packages/core/src/index.ts` re-exports `auditTrail`, which `user.ts` imports
directly from `audit.ts` — so the declaration is alive and the barrel line is
dead, exactly parallel to `renderBadge`, which that oracle already listed twice
for that reason. Verified against the three files by hand before anything was
changed, and recorded in a `corrections` block in the fixture. Bending an oracle
to match an implementation is the failure these files exist to prevent, so the
distinction between that and fixing a demonstrable omission is worth writing
down every time it comes up.

### M7 — Diff mode + GSAP Flip — **done**

The differentiator.

- `06-git.ts`: working-tree diff, `--since <ref>`, per-file churn, co-change
  pairs.
- `graph/blast.ts`: transitive dependents of the changed files, in tiers.
- `motion/flip.ts`: nodes morph between filtered positions instead of popping.
- `DiffPanel.svelte`, and the graph narrowed to the blast radius.

**Done:** switching modes animates rather than re-renders, and the blast radius
of a fixture edit is correct — asserted against the `next-app-router` graph
shape, including the dynamic import, the RPC edge and both type-only edges.

#### Answers to the questions this milestone was asked

**Is one blast-radius number useful?** No, and this is the milestone's main
design decision. A change to a type definition "affects" every module that
imports the type, and not one of them ships a different byte; reporting that as
a blast radius of ninety files trains a reader to ignore the figure entirely. So
there are four tiers — `changed`, `downstream`, `rpc`, `type` — and the last two
are one hop rather than transitive. A client component calling a changed server
action has a contract to re-check; the components rendering *that* component do
not, because nothing about their own bundle moved.

**Can GSAP Flip and the camera tween both run?** No. Two animations moving the
same pixels — one translating the whole world, one translating each node — do
not compose into anything a reader can follow. When a Flip is pending the camera
*snaps* to its new framing and Flip owns the motion, which is the better of the
two anyway because it is the one that can also show what left and what arrived.
Flip plays after `tick()` for the same reason: the camera snap is itself a state
change, and measuring before Svelte has written the new transform animates every
node towards where it used to be going.

**And the one dogfooding produced, exactly as it did at M2:** scanning this repo
reported 33 unused files, and all 33 were fixtures. They are analysis targets
deliberately excluded from `pnpm-workspace.yaml` and never installed, and the
tool had no way to be told. It is not a false positive — from the outside,
`fixtures/**` really is unreferenced — but 33 of 33 findings being noise is the
same failure as being wrong. `--ignore <glob>` is the escape hatch, repeatable,
feeding the ignore list `01-discover` already had. With it the same scan reports
zero unused files.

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

**Carried from M5:** the same question, for the same reason, about `py/`. npm
cannot include files from outside a package directory, so a published
`@vibespector/py-bridge` needs `py/vibespector_deep` copied into it — the
locator already probes both layouts, so a build step is all that is missing.
Whichever answer M9 gives to the UI question should be the answer here too.

**Carried from M7:** §8's last open question. Whether a workspace package's
entry exports count as used depends on whether the package is published, and
M9 is where that stops being unknowable.

---

## 5. The adapter interface

The single most important design decision for future extensibility. Later
frameworks become `adapters/svelte/`, or external `vibespector-adapter-*`
packages resolved from config, without the pipeline changing.

As built at M4. Two shapes differ from the original sketch, and both were
forced by composition rather than by any framework — see M4's answers.

```ts
export interface FrameworkAdapter {
  id: string;                                    // 'react' | 'next' | 'svelte'
  extends?: string;                              // 'next' extends 'react'
  detect(ctx: AnalysisContext): Promise<number>; // confidence 0..1, 0 = "not this"

  /** Files reachable by convention, not by import. Never flagged unused. */
  entryPoints(ctx): Promise<EntryPointRule[]>;

  /** Paths excluded from dead-code, each with a reason shown in the UI. */
  deadCodeIgnores(ctx): Promise<IgnoreRule[]>;

  /** Packages the framework loads that no source file imports — `react-dom`. */
  impliedDependencies?(ctx): string[];

  /** Per-file classification. `undefined` means "ask the next adapter". */
  classify(file: FileRef, sf: SourceFile | undefined): NodeKind | undefined;

  /** Framework-aware metadata. Merged in chain order, first writer wins. */
  enrich(file: FileRef, sf: SourceFile | undefined): Partial<GraphNode>;

  /** Whole-graph pass: runtime propagation, RPC edge reclassification. */
  refine?(ctx, sources: SourceLookup): void;

  knipOverrides?(ctx): Partial<KnipConfig>;
}
```

`knipOverrides` is still declared and still unused: knip understood all three
fixtures unaided, and inventing a config-merge path for a case that has not
arisen would be guessing at its shape.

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
| Adapters compose; `classify` may abstain | A Next project is also a React project and both have something true to say about the same file. An adapter forced to return a `NodeKind` has to guess, and its guess would outrank the adapter that knew. |
| `refine` is a whole-graph hook | Where a module runs, and which import edges are RPCs, are properties of the graph. `'use client'` propagates transitively and no per-file hook can express that. |
| `NodeKind` gains no member per Next filename | `loading`, `error`, `not-found` and `template` are all layout-shaped. Five near-identical colours in the legend encode noise. |
| One `SourceIndex` shared by 03 and 04 | Both stages walk the same trees for different questions. Parsing a repository twice would be the pipeline's most expensive act. |
| Props resolution stops at the file boundary | Following a type import means resolving modules and merging declarations — a type checker. A half-built one produces prop lists that are subtly wrong, which is worse than one that says it does not know. |
| The sidecar's only dependency is networkx | `nx.pagerank` needs scipy; scipy plus numpy is the difference between `--deep` working on a machine without a compiler and not. Twenty lines of power iteration is the cheaper trade. |
| The sidecar reports every failure as JSON, exit 0 | The bridge must tell "no interpreter" from "no networkx" from "the analysis crashed". A traceback on stderr with a non-zero exit collapses all three. |
| Louvain is seeded, cycles are canonicalised | Clusters that reshuffle between two scans of unchanged code are unactionable, and an `Issue.id` built from a reordering member list is a dismissal that silently stops working. |
| Unused *type* exports are `info`, not suppressed | A type exported beside the component it describes is idiomatic public API. Reporting it like a dead function is noise; hiding it loses something occasionally worth knowing. |
| Dismissals live in the project, not the browser | "We looked at this and it is fine" is a fact about the codebase. It belongs next to the code, where the second person to run the tool will find it in review. |
| Blast radius has four tiers, not one number | A type-definition edit "affects" every importer and changes nobody's bytes. One number that says ninety trains the reader to ignore it. |
| RPC and type-only tiers are one hop, not transitive | A client component calling a changed action has a contract to re-check; the components rendering *that* component do not. Following them transitively reintroduces the inflation the tiers exist to prevent. |
| Flip owns the motion; the camera snaps | Two animations moving the same pixels do not compose into something a reader can follow. Flip is the one that can also show what left and what arrived. |

---

## 7. Known risks

1. **Server actions and RSC create import edges that are not runtime edges.** A
   client component importing a `'use server'` function is an RPC. Modelled as a
   distinct `EdgeKind`; if blast-radius maths ignores that, diff mode lies.
2. ~~**`ComponentProps<typeof X>`, spreads, HOCs, generics.**~~ **Held at M4.**
   Extraction handles direct interface / type-literal / `FC<Props>` forms and
   reports `unresolved` for everything else. No type checker is built.
3. ~~**Next convention files are the entire dead-code story.**~~ **Settled at
   M4–M6.** `next/routes.ts` covers both routers and is anchored, so
   `src/components/pages/` is not a router. Every fixture's `mustNotFlag` list
   is asserted entry by entry in `deadcode.fixtures.test.ts`.
4. **Graph legibility at scale.** 3000 nodes of spaghetti is a beautiful useless
   hairball. Partly addressed at M3: node height is import-count-scaled,
   `--max-nodes` keeps the best-connected 1500, and filtering re-frames the
   camera. Folder collapsing (`lib/graph/collapse.ts`) is still owed, and it is
   the one that matters most on a genuinely large repo.
5. **Bundle size.** GSAP + Svelte + Tailwind + renderer, all inlined into the npm
   package. Budget ~1MB gzipped; lazy-load the canvas renderer. At M7: 103 kB
   gzipped total, of which 41 kB is the lazily-loaded graph chunk. Flip cost
   9 kB of that — a tenth of the remaining budget for one transition, which is
   worth re-checking at M9 but nowhere near the ceiling.
6. **Monorepo and alias resolution** is where real repos break tools. The
   `messy-monorepo` fixture exists to catch it early.

---

## 8. Open questions carried from the fixtures

Recorded in each `fixtures/*/expected.json` under `openQuestions`; repeated here
so they are not lost:

- ~~**Unused type exports.**~~ **Settled at M6.** Not a separate issue type — a
  lower severity. `UserRole` is reported as `unused-export` at `info` with
  confidence 0.6 and a reason saying that a type exported beside the component
  it describes is idiomatic public API. `ButtonProps` and `CardProps` are not
  reported at all, because knip does not consider them unused. The oracles'
  `unusedExports` lists are asserted against *warnings* only.
- ~~**Config files in the graph.**~~ **Settled at M1.** skott does include
  `next.config.mjs` in cwd mode, the assertion holds, and config files are
  nodes. `vite.config.ts` is one too.
- **Alias drift.** `react-vite-spa` declares `~` in both tsconfig paths and
  `vite.config.ts`. v1 reads tsconfig only; a vite-only alias should surface as an
  `unresolved-import` issue rather than a silently missing edge. Half-settled at
  M1: aliases resolve from tsconfig, and a bare alias that resolves to nothing
  does report `unresolved-import`. Whether to *also* read vite/webpack aliases
  is still open — M4 deliberately did not add a second alias source inside the
  React adapter, because two differently-shaped ones is the drift itself.
- **Duplicate re-export findings.** `renderBadge` is unused at both its
  declaration and the barrel re-export. Analysis should surface both (two lines to
  delete); whether the UI collapses them is a presentation call. M6 surfaces
  both and the UI does not collapse them.

- **A workspace package's entry exports are its public API, and we cannot see
  its consumers.** Raised by dogfooding at M7. Scanning this repo reports ~80
  unused exports, almost all of them the public surface of `@vibespector/schema`
  and `vibespector` — `snapshotSchema`, `main`, `startServer`. From inside the
  repository they genuinely are imported by nothing; whether that makes them
  dead depends on whether the package is published, which is not knowable from
  the source. Two rules were considered and rejected: demoting every
  package-entry export to `info` contradicts the `messy-monorepo` oracle, which
  wants exactly that finding for `renderBadge`; and demoting only packages with
  no in-repo importer fixes about a tenth of the noise while adding a rule
  nobody could predict. Left as a faithful report. **The answer arrives with the
  publish decision at M9**, because that is the milestone at which "is this
  package published" stops being unknowable.

---

## 9. CLI surface (target)

```
vibespector                      # scan cwd -> serve -> open browser
vibespector scan [dir]           # analyze only -> .vibespector/snapshot.json
vibespector serve [snapshot]     # UI against an existing snapshot
vibespector json [dir]           # stdout JSON for CI
vibespector doctor               # env check: node, git, tsconfig, python sidecar
```

Flags: `--mode overview|dead|diff` · `--since <ref>` · `--deep` ·
`--ignore <glob>` · `--port` · `--host` · `--out` · `--no-open` · `--quiet` ·
`--max-nodes`

Still rejected by name with the milestone they arrive in: `--watch` and
`--no-cache` (M8).

`--since` implies `--mode diff` unless `--mode` is given explicitly. Asking for
a diff and landing on the overview answers a different question from the one
that was asked.

`--ignore` was added at M7 after dogfooding: this repo's `fixtures/` are
analysis targets excluded from the workspace and never installed, and without an
escape hatch every one of them is correctly but uselessly reported as dead.
