# fixtures

Analysis targets, not workspace members. They are deliberately excluded from
`pnpm-workspace.yaml` and are **never installed** — their dependencies exist only
as strings in a `package.json` for the framework detectors to read.

Each fixture ships an `expected.json` describing what a correct analysis must
find. Those files are the oracle the `core` test suite asserts against, and they
are written by hand *before* the analyzer that satisfies them.

| Fixture           | Exercises                                                                     |
| ----------------- | ----------------------------------------------------------------------------- |
| `next-app-router` | App Router entrypoints, `use client`/`use server`, path aliases, RPC edges     |
| `react-vite-spa`  | Plain React, Vite aliases, an unused component and an unused export           |
| `messy-monorepo`  | pnpm workspaces, cross-package edges, a cross-package cycle, real dead code    |

## Why hand-written expectations

Every one of these fixtures contains at least one case that a naive analyzer gets
wrong, and the failure mode is always the same: something is reported as dead
when it is load-bearing. `app/page.tsx` has no importer. `middleware.ts` has no
importer. A server action is imported by a client component but is not in its
bundle. If those come out wrong the dead-code feature is worse than useless,
because a tool that cries wolf gets uninstalled after the first false positive.

Recording the answers up front means the analyzer is written against a target
rather than being graded on whatever it happens to produce.
