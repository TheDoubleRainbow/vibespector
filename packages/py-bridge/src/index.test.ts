import { describe, expect, it } from "vitest";
import { locateSidecar, probeSidecar, runDeepAnalysis } from "./index.js";

const cwd = process.cwd();

/**
 * The sidecar is optional, so its test suite has to be too.
 *
 * A machine without python3 or without networkx is a supported configuration —
 * it is the configuration the fallback exists for — and failing the build there
 * would make the optional dependency mandatory by the back door.
 */
const probe = await probeSidecar({ cwd });
const withSidecar = probe.ok ? describe : describe.skip;

describe("locateSidecar", () => {
  it("finds the python package from inside the workspace", async () => {
    await expect(locateSidecar()).resolves.toMatch(/py$/);
  });
});

describe("probeSidecar", () => {
  it("never throws, whatever the environment", () => {
    expect(typeof probe.ok).toBe("boolean");
  });

  it("explains itself when it cannot run", () => {
    if (probe.ok) return;
    // `doctor` prints this verbatim, so an empty or generic message is a bug.
    expect(probe.message.length).toBeGreaterThan(0);
    expect([
      "no-python",
      "no-sidecar",
      "missing-dependency",
      "spawn-failed",
      "bad-response",
      "timeout",
    ]).toContain(probe.kind);
  });
});

withSidecar("runDeepAnalysis", () => {
  const request = {
    nodes: ["a.ts", "b.ts", "c.ts", "d.ts", "types.ts"],
    edges: [
      { from: "a.ts", to: "b.ts", kind: "import" },
      { from: "b.ts", to: "a.ts", kind: "import" },
      { from: "b.ts", to: "c.ts", kind: "import" },
      { from: "c.ts", to: "d.ts", kind: "import" },
      { from: "d.ts", to: "types.ts", kind: "type-only" },
    ],
  };

  it("returns metrics for every node", async () => {
    const result = await runDeepAnalysis(request, { cwd });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(Object.keys(result.metrics).sort()).toEqual([
      "a.ts",
      "b.ts",
      "c.ts",
      "d.ts",
      "types.ts",
    ]);
    for (const metrics of Object.values(result.metrics)) {
      expect(metrics.pagerank).toBeGreaterThanOrEqual(0);
      expect(metrics.betweenness).toBeGreaterThanOrEqual(0);
    }
  });

  it("produces a pagerank vector that sums to one", async () => {
    // The check that catches a dangling-node bug. A leaf util is most of a real
    // codebase, and dropping their mass deflates every score in the graph.
    const result = await runDeepAnalysis(request, { cwd });
    if (!result.ok) throw new Error(result.message);

    const total = Object.values(result.metrics).reduce(
      (sum, metrics) => sum + metrics.pagerank,
      0,
    );
    expect(total).toBeCloseTo(1, 5);
  });

  it("finds the real cycle and ignores the erased edge", async () => {
    const result = await runDeepAnalysis(request, { cwd });
    if (!result.ok) throw new Error(result.message);

    expect(result.cycles).toEqual([["a.ts", "b.ts"]]);
    expect(result.feedbackEdges[0]).toMatchObject({ breaks: 1 });
  });

  it("is deterministic across runs", async () => {
    // Louvain is randomised. Clusters that reshuffle between two scans of the
    // same code tell you nothing you can act on, which is why the seed is fixed.
    const [first, second] = await Promise.all([
      runDeepAnalysis(request, { cwd }),
      runDeepAnalysis(request, { cwd }),
    ]);

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it("survives an empty graph", async () => {
    const result = await runDeepAnalysis({ nodes: [], edges: [] }, { cwd });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clusters).toEqual([]);
    expect(result.notes.join(" ")).toContain("Empty graph");
  });

  it("ignores edges naming a node that is not in the graph", async () => {
    const result = await runDeepAnalysis(
      { nodes: ["a.ts"], edges: [{ from: "a.ts", to: "gone.ts", kind: "import" }] },
      { cwd },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.metrics)).toEqual(["a.ts"]);
  });

  it("reports a timeout instead of hanging the scan", async () => {
    const big = {
      nodes: Array.from({ length: 400 }, (_, index) => `m${index}.ts`),
      edges: [] as Array<{ from: string; to: string; kind: string }>,
    };

    // 1ms cannot be met even by a no-op interpreter start-up, so this pins the
    // failure path rather than the analysis.
    const result = await runDeepAnalysis(big, { cwd, timeoutMs: 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe("timeout");
  });
});
