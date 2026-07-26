# vibespector

Understand a React/Next codebase without reading all of it.

Run it in any project and it statically analyzes the module graph, classifies every
file, finds dead code, and projects your uncommitted diff onto the architecture —
then opens a local UI to explore it.

```bash
npx vibespector
```

> **Status: pre-alpha.** Milestones 0–7 of 9 are done: all three modes work.
> The module graph is built and correct, files are classified by framework role
> and by where they run, dead code is reported with a reason for every finding,
> and your working-tree diff is projected onto the architecture. What is left is
> caching and watch mode (M8) and publishing (M9), so nothing is on npm yet.
>
> The roadmap, architecture, decision log and open questions live in
> [PLAN.md](./PLAN.md).

## Three modes

| Mode            | Question it answers                                           | Status           |
| --------------- | ------------------------------------------------------------- | ---------------- |
| **Overview**    | What is this codebase, and how do the modules relate?         | tree + graph + detail drawer |
| **Dead code**   | What can I safely delete?                                     | unused files, exports and dependencies, each with a reason |
| **Uncommitted** | What did my working tree touch, and what is downstream of it? | four-tier blast radius |

### What it knows about a file

The React and Next adapters classify every file by what it *is* (`page`,
`layout`, `api-route`, `server-action`, `component`, `hook`, `util`, `type`, …)
and, separately, by where it *runs*. Runtime is propagated from `'use client'`
and `'use server'` directives and from Next's convention files, across the
import graph — so a component with no directive is server or client depending on
which entry point reaches it, which is how Next itself decides.

A module reached by neither graph stays `unknown`. It runs nowhere, and calling
it `server` because most code is would be inventing a fact about dead code.

Selecting a file opens a drawer with its description, its exported symbols, and
— for components — a props table. Props are extracted from a local interface, an
inline type literal or an `FC<Props>` type argument; anything built from
`ComponentProps<typeof X>`, a spread or an HOC reports `unresolved` with an empty
list rather than showing a partial surface as though it were the whole one.

### Dead code

`vibespector --mode dead` lists unused files, unused exports and unused
dependencies. Every finding carries a reason, rendered verbatim, and dismissals
are written to `.vibespector/dismissed.json` in the project — "we looked at this
and it is fine" is a fact about the codebase, so it belongs next to the code
where the next person will find it in review.

Framework conventions are excluded by name: `app/page.tsx`, `middleware.ts` and
a package's declared entry point have no importers by design, and a tool that
tells you to delete your application gets uninstalled before it gets read.

### Uncommitted

`vibespector --mode diff`, or `--since main` for what a branch has done. Your
diff is projected onto the graph and split into four tiers, because one number
would be useless:

- **Changed** — what you edited.
- **Downstream** — transitively imports it. These rebuild.
- **Across an RPC boundary** — calls a changed server action. The code never
  shipped in their bundle, so nothing rebuilds, but the contract just moved.
- **Type-only** — reaches the change through `import type` alone. Those edges
  are erased at build time: a recompile, not a rebuild.

### Deep analysis

`--deep` runs an optional Python sidecar for the three things that genuinely
need a graph library: Louvain community detection, betweenness centrality, and a
greedy minimum-feedback-arc-set — "cut these 3 edges and 14 cycles vanish".

The clusters are the interesting output: they are the subsystems the code
actually has, which frequently disagree with the ones the folder tree claims.
Install it with `python3 -m pip install networkx`; `vibespector doctor` reports
whether it is available. Everything else works without it.

### The graph

Layout is computed once by the analyzer and shipped inside the snapshot, so the
picture is identical every time you open it — a map you have to re-learn on each
visit is not a map. Drag to pan, scroll to zoom, `+` / `-` / `0` from the
keyboard. Selecting a file dims everything except it, what it imports, and what
imports it; edges that vanish at build time (`import type`) are dashed, and lazy
`import()` boundaries are dotted.

## Commands

```
vibespector [dir]              scan, serve and open the browser
vibespector scan [dir]         analyze only, write .vibespector/snapshot.json
vibespector serve [snapshot]   serve the UI against an existing snapshot
vibespector json [dir]         write a snapshot to stdout, for CI
vibespector doctor [dir]       report what this environment supports
```

```
--mode overview|dead|diff   which mode the UI opens in
--since <ref>               diff against a ref instead of the working tree
--deep                      run the Python sidecar
--ignore <glob>             exclude paths from analysis (repeatable)
--max-nodes <n>             how many modules the graph draws (default 1500)
--port <n>  --host <h>  --out <path>  --no-open  --quiet
```

`--since` implies `--mode diff` unless you say otherwise: asking for a diff and
landing on the overview answers a different question from the one you asked.

`--max-nodes` caps the drawing, not the analysis. Every file stays in the
snapshot, the tree and the search box.

`--ignore` exists because this repo needed it. `fixtures/` here are analysis
targets that are deliberately never installed, and without an escape hatch every
one of them is correctly but uselessly reported as dead code.

Flags the roadmap promises but no milestone has built yet — `--watch` and
`--no-cache` — are rejected by name with the milestone they arrive in. A flag
that is silently accepted and does nothing is worse than one that fails.

## Repo layout

```
packages/schema     the Snapshot contract (zod). Everything else depends on this.
packages/core       analysis engine — skott, ts-morph, knip, git, elkjs
packages/cli        the published `vibespector` bin: scan, serve, json, doctor
packages/py-bridge  spawns the optional Python deep-analysis sidecar
apps/ui             Svelte 5 + Vite SPA (daisyUI + GSAP), built into the CLI
py/                 optional networkx sidecar: clusters, centrality, cycle cuts
fixtures/           analysis targets used by tests — never installed
```

`core` never touches the UI and the UI never touches the filesystem. They only ever
exchange a versioned `Snapshot` JSON document. That boundary is what makes
`vibespector json` usable in CI and makes snapshot-vs-snapshot diffing possible.

## Development

This repo uses pnpm workspaces. If `pnpm` is not on your PATH, drive it through
corepack (bundled with Node ≥ 20) — no global install needed:

```bash
corepack pnpm install
```

pnpm is also pinned as a root devDependency. That is not redundancy: the corepack
shim is not visible to child processes, so without a local copy on
`node_modules/.bin` any script that shells out to `pnpm -r` fails. After the first
install, recursive scripts work regardless of how you invoke the outer command.

Then:

```bash
corepack pnpm build
```

```bash
corepack pnpm test
```

If you do have pnpm installed globally, drop the `corepack` prefix everywhere.

After a build, the CLI runs from the workspace:

```bash
node packages/cli/dist/main.js .
```

To iterate on the UI against a live snapshot, run `vibespector serve` in one
terminal and `corepack pnpm --filter @vibespector/ui dev` in another — the Vite
dev server proxies `/api` to the CLI on port 7717.

### Toolchain notes

- **Node ≥ 20.11**, ESM only. No CommonJS build.
- **TypeScript is pinned to `~5.9`.** skott depends on `typescript@^5.9`, so the
  workspace stays on 5.x rather than moving to TS 7 until that lands upstream.

## License

MIT
