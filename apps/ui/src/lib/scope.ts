import type { Snapshot } from "@vibespector/schema";
import { clusterNodeIds } from "./filter.js";
import { deriveBlastRadius } from "./graph/blast.js";
import type { Mode } from "./state/url.js";

/**
 * Which nodes the current mode and cluster admit, before search and folders.
 *
 * One function for both call sites — the tree in `App.svelte` and the graph in
 * `GraphCanvas.svelte` — because the two showing different sets is the single
 * most confusing thing this UI could do, and two inline expressions computing
 * "the same" thing is exactly how that happens.
 *
 * `undefined` means "no restriction", which is not the same as an empty set:
 * diff mode against a repository with no git context must show the whole graph
 * with an explanation beside it, not an empty canvas.
 */
export function scopeIds(
  snapshot: Snapshot | null,
  mode: Mode,
  cluster: string | null,
): ReadonlySet<string> | undefined {
  const byCluster = clusterNodeIds(snapshot, cluster);
  const byMode = mode === "diff" ? blastIds(snapshot) : undefined;

  if (byMode === undefined) return byCluster;
  if (byCluster === undefined) return byMode;

  // Both active: the intersection, so a cluster chip narrows the blast radius
  // rather than replacing it.
  return new Set([...byMode].filter((id) => byCluster.has(id)));
}

/**
 * The blast radius as a node set, or `undefined` when there is no diff.
 *
 * An empty diff deliberately returns `undefined` rather than an empty set. A
 * clean working tree should leave the graph as it was, with the panel saying
 * "nothing has changed" — blanking the canvas would look like a broken filter.
 */
function blastIds(snapshot: Snapshot | null): ReadonlySet<string> | undefined {
  const radius = deriveBlastRadius(snapshot);
  if (!radius.available || radius.relations.size === 0) return undefined;
  return new Set(radius.relations.keys());
}
