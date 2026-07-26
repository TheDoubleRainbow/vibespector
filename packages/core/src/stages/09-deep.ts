import { runDeepAnalysis, type DeepResult } from "@vibespector/py-bridge";
import { createGroupId, type Group } from "@vibespector/schema";
import type { AnalysisContext } from "../context.js";
import type { Stage, StageOutcome } from "../pipeline.js";

/**
 * The optional Python sidecar.
 *
 * Runs only under `--deep`, and improves on `07-metrics` rather than replacing
 * it: betweenness centrality and Louvain communities are the two things worth
 * a subprocess, because neither has a cheap approximation and both answer
 * questions the folder tree cannot.
 *
 * Clusters are the genuinely novel output. A community that disagrees with the
 * directory structure is the tool telling you the subsystem you actually have
 * is not the one your folders claim — which is the sort of thing nobody
 * discovers by reading files one at a time.
 *
 * Every failure is a skipped stage with a note, never a thrown error. An
 * optional component that can abort a scan is not optional, and the JS floor
 * underneath it has already produced a usable snapshot by the time this runs.
 */
export const deepStage: Stage = {
  id: "09-deep",

  async run(ctx: AnalysisContext): Promise<StageOutcome> {
    if (!ctx.options.deep) {
      return {
        skipped: true,
        note: "Pass --deep to run the Python sidecar (clusters, betweenness, cycle cuts).",
      };
    }
    if (ctx.nodes.size === 0) {
      return { skipped: true, note: "No modules to analyze." };
    }

    const outcome = await runDeepAnalysis(
      {
        nodes: [...ctx.nodes.keys()],
        edges: [...ctx.edges.values()].map((edge) => ({
          from: edge.from,
          to: edge.to,
          kind: edge.kind,
        })),
      },
      { cwd: ctx.root },
    );

    if (!outcome.ok) {
      return { skipped: true, note: `${outcome.kind}: ${outcome.message}` };
    }

    applyMetrics(ctx, outcome);
    const clusters = applyClusters(ctx, outcome);
    applyFeedbackEdges(ctx, outcome);

    ctx.engines["vibespector_deep"] = "python";

    const notes = [
      `${clusters} architectural clusters`,
      `${outcome.cycles.length} cycles`,
      ...outcome.notes,
    ];
    return { note: notes.join(", ") };
  },
};

/**
 * Overwrites the JS metrics with the sidecar's.
 *
 * Both are real PageRank; the sidecar's is the one that comes with betweenness
 * computed the same way over the same graph, and keeping two differently-sourced
 * numbers on one node would make them disagree at the third decimal for no
 * reason anybody could explain. Degree is left alone — it is exact either way.
 */
function applyMetrics(ctx: AnalysisContext, result: DeepResult): void {
  for (const [id, metrics] of Object.entries(result.metrics)) {
    const node = ctx.nodes.get(id);
    if (node === undefined) continue;
    node.metrics = {
      inDegree: node.metrics?.inDegree ?? 0,
      outDegree: node.metrics?.outDegree ?? 0,
      pagerank: metrics.pagerank,
      betweenness: metrics.betweenness,
    };
  }
}

function applyClusters(ctx: AnalysisContext, result: DeepResult): number {
  let added = 0;

  for (const cluster of result.clusters) {
    const nodes = cluster.nodes.filter((id) => ctx.nodes.has(id));
    if (nodes.length === 0) continue;

    const group: Group = {
      id: createGroupId("cluster", cluster.id),
      label: cluster.label,
      kind: "cluster",
      nodes,
      colorIndex: ctx.groups.size + added,
    };
    ctx.groups.set(group.id, group);

    for (const id of nodes) {
      const node = ctx.nodes.get(id);
      if (node !== undefined) node.cluster = group.id;
    }

    added += 1;
  }

  return added;
}

/**
 * Attaches "cut these edges" advice to the cycles `07-metrics` already found.
 *
 * Appended to the existing issue rather than raised as a new one, because it is
 * not a second finding — it is the answer to the question the first one
 * provokes. A list of twenty cycles beside a list of three edges that would
 * kill fourteen of them is one insight split across two places.
 */
function applyFeedbackEdges(ctx: AnalysisContext, result: DeepResult): void {
  if (result.feedbackEdges.length === 0) return;

  const advice = result.feedbackEdges
    .slice(0, 5)
    .map((edge) => `${edge.from} → ${edge.to} (breaks ${edge.breaks})`)
    .join("; ");

  const total = result.feedbackEdges.reduce((sum, edge) => sum + edge.breaks, 0);

  for (const issue of ctx.issues) {
    if (issue.type !== "cycle") continue;
    issue.reason +=
      `\n\nDeep analysis: cutting ${result.feedbackEdges.length} ` +
      `${result.feedbackEdges.length === 1 ? "edge" : "edges"} would break ${total} ` +
      `${total === 1 ? "cycle" : "cycles"} across the project — ${advice}.`;
  }
}
