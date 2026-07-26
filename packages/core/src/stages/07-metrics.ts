import graphologyModule from "graphology";
import pagerankModule from "graphology-metrics/centrality/pagerank.js";
import { createIssueId, type NodeMetrics } from "@vibespector/schema";
import type { AnalysisContext } from "../context.js";
import type { Stage, StageOutcome } from "../pipeline.js";
import { ERASED_EDGE_KINDS, findCycles, forwardIndex } from "../util/reachability.js";

/**
 * The same CommonJS interop cast `08-layout` makes for elkjs, for the same
 * reason: the typings declare an `export default`, but under Node's ESM interop
 * the runtime default import *is* `module.exports` — the constructor and the
 * function — while TypeScript models it as the namespace object. Taking the
 * runtime truth here beats turning on `esModuleInterop` repo-wide for two
 * dependencies.
 */
interface MinimalGraph {
  addNode(id: string): void;
  hasNode(id: string): boolean;
  hasDirectedEdge(from: string, to: string): boolean;
  addDirectedEdge(from: string, to: string): void;
}

const Graph = graphologyModule as unknown as new (options?: {
  type?: string;
  allowSelfLoops?: boolean;
}) => MinimalGraph;

const pagerank = pagerankModule as unknown as (
  graph: MinimalGraph,
  options?: { alpha?: number },
) => Record<string, number>;

/**
 * Degree, PageRank and cycles — computed in JavaScript, always.
 *
 * This stage is the floor. `09-deep` improves on it when the Python sidecar is
 * available, but nothing here may depend on that: a user who never installs
 * python must still get node sizes that mean something and a cycle report they
 * can act on. "Optional" has to mean the tool is whole without it.
 *
 * Every measure runs on the *runtime* graph, with `type-only` and
 * `server-action` edges removed. A type import is erased at build time and an
 * action call is a network hop; counting either inflates the importance of
 * every module they touch and — for cycles — invents loops that do not exist.
 * The `messy-monorepo` fixture contains exactly that trap.
 */
export const metricsStage: Stage = {
  id: "07-metrics",

  run(ctx: AnalysisContext): Promise<StageOutcome> {
    if (ctx.nodes.size === 0) {
      return Promise.resolve({ skipped: true, note: "No modules to measure." });
    }

    const degrees = countDegrees(ctx);
    const ranks = computePagerank(ctx);

    for (const [id, node] of ctx.nodes) {
      const degree = degrees.get(id) ?? { inDegree: 0, outDegree: 0 };
      const metrics: NodeMetrics = { ...degree };
      const rank = ranks.get(id);
      if (rank !== undefined) metrics.pagerank = rank;
      node.metrics = metrics;
    }

    const cycles = reportCycles(ctx);

    return Promise.resolve({
      note: `${ctx.nodes.size} nodes measured${cycles === 0 ? "" : `, ${cycles} cycles`}`,
    });
  },
};

function countDegrees(
  ctx: AnalysisContext,
): Map<string, { inDegree: number; outDegree: number }> {
  const degrees = new Map<string, { inDegree: number; outDegree: number }>();
  for (const id of ctx.nodes.keys()) degrees.set(id, { inDegree: 0, outDegree: 0 });

  // Degree counts every edge, erased or not: "how many modules mention this
  // file" is a different and also useful question from "what ships together",
  // and it is the one a reader scanning the tree is asking.
  for (const edge of ctx.edges.values()) {
    const from = degrees.get(edge.from);
    const to = degrees.get(edge.to);
    if (from !== undefined) from.outDegree += 1;
    if (to !== undefined) to.inDegree += 1;
  }

  return degrees;
}

/**
 * PageRank over the runtime graph.
 *
 * Better than a raw importer count for the thing it drives — how big a node is
 * drawn — because it weights an import from a widely-used module above one from
 * a leaf. A util imported once by the entry point matters more than a util
 * imported once by dead code, and degree cannot tell those apart.
 */
function computePagerank(ctx: AnalysisContext): Map<string, number> {
  const graph = new Graph({ type: "directed", allowSelfLoops: false });
  for (const id of ctx.nodes.keys()) graph.addNode(id);

  for (const edge of ctx.edges.values()) {
    if (ERASED_EDGE_KINDS.has(edge.kind)) continue;
    if (edge.from === edge.to) continue;
    if (!graph.hasNode(edge.from) || !graph.hasNode(edge.to)) continue;
    if (graph.hasDirectedEdge(edge.from, edge.to)) continue;
    graph.addDirectedEdge(edge.from, edge.to);
  }

  try {
    return new Map(Object.entries(pagerank(graph, { alpha: 0.85 })));
  } catch {
    // A degenerate graph is not worth losing the degree counts over.
    return new Map();
  }
}

/**
 * Reports each import cycle as an issue.
 *
 * `info` rather than `warning`, because a cycle is a fact about the code and
 * not automatically a defect — the `next-app-router` fixture's cycle is
 * reachable, exercised and entirely alive. Presenting every one as a problem to
 * fix is how a findings list gets ignored.
 */
function reportCycles(ctx: AnalysisContext): number {
  const cycles = findCycles(ctx.nodes.keys(), forwardIndex(ctx.edges.values()));

  for (const cycle of cycles) {
    ctx.issues.push({
      id: createIssueId("cycle", cycle),
      type: "cycle",
      severity: "info",
      message:
        cycle.length === 1
          ? `${cycle[0]} imports itself.`
          : `${cycle.length} modules import each other in a loop: ${cycle.join(" → ")} → ${cycle[0]}.`,
      nodes: cycle,
      symbols: [],
      detectedBy: "core:07-metrics",
      reason:
        "Every edge in this loop survives the build, so the modules cannot be " +
        "loaded independently. `import type` edges are excluded, because those " +
        "are erased and would manufacture cycles that do not exist.",
      confidence: 1,
    });
  }

  return cycles.length;
}
