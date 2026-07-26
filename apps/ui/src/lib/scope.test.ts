import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode, Snapshot } from "@vibespector/schema";
import {
  createEdgeId,
  createNodeId,
  extOf,
  folderOf,
  nameOf,
  parseSnapshot,
} from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { scopeIds } from "./scope.js";

function node(path: string): GraphNode {
  return {
    id: createNodeId(path),
    path,
    name: nameOf(path),
    folder: folderOf(path),
    ext: extOf(path),
    kind: "unknown",
    runtime: "unknown",
    thirdParty: [],
    builtin: [],
  };
}

function edge(from: string, to: string): GraphEdge {
  return { id: createEdgeId(from, to, "import"), from, to, kind: "import" };
}

const NODES = ["a.ts", "b.ts", "c.ts", "d.ts"];
const EDGES = [edge("b.ts", "a.ts"), edge("c.ts", "b.ts")];

function snapshot(options: { changed?: string[]; clusters?: string[][] } = {}): Snapshot {
  return parseSnapshot(
    minimalSnapshotInput({
      nodes: NODES.map(node),
      edges: EDGES,
      groups: (options.clusters ?? []).map((nodes, index) => ({
        id: `cluster:cluster:${index}`,
        label: `cluster ${index}`,
        kind: "cluster",
        nodes,
      })),
      ...(options.changed === undefined
        ? {}
        : {
            git: {
              available: true,
              mode: "working-tree",
              changed: options.changed.map((path) => ({
                path,
                status: "modified",
                added: 1,
                removed: 0,
              })),
              coChange: [],
              sampledCommits: 5,
            },
          }),
    }),
  );
}

describe("scopeIds", () => {
  it("restricts nothing in overview mode", () => {
    expect(scopeIds(snapshot(), "overview", null)).toBeUndefined();
    expect(scopeIds(snapshot(), "dead", null)).toBeUndefined();
  });

  it("narrows diff mode to the blast radius", () => {
    // `a.ts` changed; `b.ts` imports it and `c.ts` imports `b.ts`. `d.ts` is
    // untouched and does not belong in the view.
    const ids = scopeIds(snapshot({ changed: ["a.ts"] }), "diff", null);
    expect([...(ids ?? [])].sort()).toEqual(["a.ts", "b.ts", "c.ts"]);
  });

  it("leaves the graph alone when there is no git context", () => {
    // Not an empty set. Diff mode against a downloaded directory should show
    // the graph with an explanation beside it, not a blank canvas.
    expect(scopeIds(snapshot(), "diff", null)).toBeUndefined();
  });

  it("leaves the graph alone for a clean working tree", () => {
    expect(scopeIds(snapshot({ changed: [] }), "diff", null)).toBeUndefined();
  });

  it("applies a cluster in any mode", () => {
    const ids = scopeIds(snapshot({ clusters: [["a.ts", "d.ts"]] }), "overview", "cluster:cluster:0");
    expect([...(ids ?? [])].sort()).toEqual(["a.ts", "d.ts"]);
  });

  it("intersects a cluster with the blast radius rather than replacing it", () => {
    // A chip narrows what you are already looking at. Replacing would silently
    // widen the view back out to files the diff never touched.
    const ids = scopeIds(
      snapshot({ changed: ["a.ts"], clusters: [["a.ts", "b.ts", "d.ts"]] }),
      "diff",
      "cluster:cluster:0",
    );
    expect([...(ids ?? [])].sort()).toEqual(["a.ts", "b.ts"]);
  });

  it("handles a snapshot that has not loaded", () => {
    expect(scopeIds(null, "diff", null)).toBeUndefined();
  });
});
