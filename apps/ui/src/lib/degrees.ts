import type { GraphEdge } from "@vibespector/schema";

export interface Degree {
  /** First-party modules this one imports. */
  imports: number;
  /** First-party modules that import it. */
  importedBy: number;
}

/**
 * Counts each node's inbound and outbound edges.
 *
 * `metrics.inDegree` and `metrics.outDegree` will carry this once `07-metrics`
 * lands. Until then the numbers are derived here, from the edge list the
 * snapshot already ships, rather than left blank — "0 importers" on a file is
 * the single most useful thing the tree can say about it.
 */
export function deriveDegrees(edges: readonly GraphEdge[]): Map<string, Degree> {
  const degrees = new Map<string, Degree>();

  const at = (id: string): Degree => {
    const existing = degrees.get(id);
    if (existing !== undefined) return existing;
    const created: Degree = { imports: 0, importedBy: 0 };
    degrees.set(id, created);
    return created;
  };

  for (const edge of edges) {
    at(edge.from).imports += 1;
    at(edge.to).importedBy += 1;
  }

  return degrees;
}
