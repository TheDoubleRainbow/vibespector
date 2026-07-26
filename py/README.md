# vibespector_deep

The optional deep-analysis sidecar. Spawned by `@vibespector/py-bridge` when you
pass `--deep`, one process per scan, JSON in on stdin and JSON out on stdout.

```sh
python3 -m pip install networkx
vibespector scan --deep
```

`vibespector doctor` reports whether it is available and why not, if not.

## What it adds

Everything here is an *improvement* on a snapshot that is already complete.
`07-metrics` computes degree, PageRank and cycles in JavaScript and always runs;
this package exists for the three things that genuinely need a graph library:

| Output          | Why it needs a sidecar                                                      |
| --------------- | --------------------------------------------------------------------------- |
| **Clusters**    | Louvain community detection. The subsystems the code *has*, which routinely disagree with the ones the folder tree claims — the single most interesting thing the tool can tell you. |
| **Betweenness** | No cheap approximation, and it is what finds the chokepoints every import path runs through. Those are the refactoring hazards. |
| **Cycle cuts**  | A greedy minimum-feedback-arc-set: "cut these 3 edges and 14 cycles vanish". |

## Why one-shot subprocesses

No HTTP, no daemon, no shared state. A one-shot process is trivially
cancellable, cannot leak between runs, and fails in exactly one way the caller
already has to handle. The bridge enforces a wall-clock timeout, because an
optional component that can hang a scan is not optional.

For the same reason, **every failure is JSON on stdout with exit code 0** —
missing interpreter, missing networkx, a crash inside the analysis. A non-zero
exit with a traceback on stderr collapses three situations the bridge has to
tell apart into one unhelpful outcome.

## Dependencies

`networkx` only. `nx.pagerank` needs scipy, so PageRank is written out by hand in
`analysis.py` instead: scipy plus numpy is a much higher install bar, and paying
it for twenty lines of arithmetic would stand between most users and `--deep`.

## Determinism

Louvain is randomised and the seed is fixed. Clusters that reshuffle between two
scans of unchanged code tell you nothing you can act on. Cycles are rotated to
start at their smallest member for the same reason — an `Issue.id` built from a
member list that reorders is a dismissal that stops working.
