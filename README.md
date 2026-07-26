# vibespector

Understand a React/Next codebase without reading all of it.

Run it in any project and it statically analyzes the module graph, classifies every
file, finds dead code, and projects your uncommitted diff onto the architecture —
then opens a local UI to explore it.

```bash
npx vibespector
```

> **Status: pre-alpha.** Milestones 0–3 of 9 are done: the module graph is built
> and correct, the CLI runs, and the UI is a searchable file tree beside a
> pan-and-zoom graph. Files are not yet classified by framework role, and nothing
> is published.
>
> The roadmap, architecture, decision log and open questions live in
> [PLAN.md](./PLAN.md).

## Three modes

| Mode            | Question it answers                                           | Status           |
| --------------- | ------------------------------------------------------------- | ---------------- |
| **Overview**    | What is this codebase, and how do the modules relate?         | tree + graph     |
| **Dead code**   | What can I safely delete?                                     | milestone 6      |
| **Uncommitted** | What did my working tree touch, and what is downstream of it? | milestone 7      |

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

`--max-nodes <n>` (default 1500) caps how many modules the graph draws, keeping
the best-connected ones. It is a cap on the drawing, not on the analysis: every
file stays in the snapshot, the tree and the search box.

Flags the roadmap promises but no milestone has built yet — `--watch`, `--deep`,
`--mode`, `--since` — are rejected by name with the milestone they arrive in.
A flag that is silently accepted and does nothing is worse than one that fails.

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
