import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode, LayoutNode, Snapshot } from "@vibespector/schema";
import { createEdgeId, extOf, folderOf, nameOf, parseSnapshot } from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { colorSlots, curve, deriveGraph } from "./derive.js";

function node(path: string): GraphNode {
  return {
    id: path,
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

function edge(from: string, to: string, kind: GraphEdge["kind"] = "import"): GraphEdge {
  return { id: createEdgeId(from, to, kind), from, to, kind };
}

const NODES = [
  node("src/app/page.tsx"),
  node("src/components/Button.tsx"),
  node("src/lib/format.ts"),
  node("packages/ui/index.ts"),
];

const EDGES = [
  edge("src/app/page.tsx", "src/components/Button.tsx"),
  edge("src/components/Button.tsx", "src/lib/format.ts"),
  edge("src/app/page.tsx", "src/lib/format.ts", "type-only"),
];

function box(x: number, y: number): LayoutNode {
  return { x, y, width: 120, height: 30 };
}

function snapshot(overrides: { positioned?: string[] } = {}): Snapshot {
  const positioned = overrides.positioned ?? NODES.map((entry) => entry.id);
  const nodes: Record<string, LayoutNode> = {};
  positioned.forEach((id, index) => {
    nodes[id] = box(index * 200, index * 100);
  });

  return parseSnapshot(
    minimalSnapshotInput({
      nodes: NODES,
      edges: EDGES,
      layout: {
        engine: "elkjs",
        algorithm: "layered",
        bounds: { width: 800, height: 400 },
        nodes,
      },
    }),
  );
}

const NO_FILTERS = { query: "", folders: [], selected: null };
const ids = (graph: { nodes: Array<{ node: GraphNode }> }): string[] =>
  graph.nodes.map((entry) => entry.node.id);

describe("deriveGraph", () => {
  it("returns nothing for a snapshot with no layout", () => {
    const without = parseSnapshot(minimalSnapshotInput({ nodes: NODES, edges: EDGES }));
    expect(deriveGraph(without, NO_FILTERS).nodes).toEqual([]);
  });

  it("returns nothing before the snapshot has loaded", () => {
    expect(deriveGraph(null, NO_FILTERS)).toEqual(
      expect.objectContaining({ nodes: [], edges: [] }),
    );
  });

  it("positions every filtered node", () => {
    const graph = deriveGraph(snapshot(), NO_FILTERS);
    expect(ids(graph).sort()).toEqual(NODES.map((entry) => entry.id).sort());
    expect(graph.undrawn).toBe(0);
  });

  it("applies the search query", () => {
    const graph = deriveGraph(snapshot(), { ...NO_FILTERS, query: "components" });
    expect(ids(graph)).toEqual(["src/components/Button.tsx"]);
  });

  it("drops edges whose other end was filtered away", () => {
    // An edge to a node nobody can see is a line into empty space — the single
    // most confusing thing a filtered graph can draw.
    const graph = deriveGraph(snapshot(), { ...NO_FILTERS, query: "components" });
    expect(graph.edges).toEqual([]);
  });

  it("counts filtered nodes the layout has no position for", () => {
    const graph = deriveGraph(
      snapshot({ positioned: ["src/app/page.tsx", "src/lib/format.ts"] }),
      NO_FILTERS,
    );
    expect(ids(graph).sort()).toEqual(["src/app/page.tsx", "src/lib/format.ts"]);
    expect(graph.undrawn).toBe(2);
  });

  it("labels the selection, its imports and its importers", () => {
    const graph = deriveGraph(snapshot(), {
      ...NO_FILTERS,
      selected: "src/components/Button.tsx",
    });
    const relations = Object.fromEntries(
      graph.nodes.map((entry) => [entry.node.id, entry.relation]),
    );

    expect(relations["src/components/Button.tsx"]).toBe("selected");
    expect(relations["src/lib/format.ts"]).toBe("imports");
    expect(relations["src/app/page.tsx"]).toBe("importedBy");
    expect(relations["packages/ui/index.ts"]).toBe("none");
  });

  it("leaves everything unmarked when the selection is filtered out", () => {
    const graph = deriveGraph(snapshot(), {
      ...NO_FILTERS,
      query: "lib",
      selected: "src/components/Button.tsx",
    });
    expect(graph.nodes.every((entry) => entry.relation === "none")).toBe(true);
  });

  it("counts degrees from the whole graph, not the visible part", () => {
    // `format.ts` has two importers in the project. Filtering to it alone must
    // not report that it has none — that would make filtering look like deletion.
    const graph = deriveGraph(snapshot(), { ...NO_FILTERS, query: "format" });
    expect(graph.nodes[0]?.importers).toBe(2);
  });

  it("reports the box the visible nodes occupy, not the whole layout", () => {
    const graph = deriveGraph(snapshot(), { ...NO_FILTERS, query: "lib/format" });

    // `format.ts` is the third node, at 400,200 in this fixture's fake layout.
    expect(graph.extent).toEqual({ x: 400, y: 200, width: 120, height: 30 });
    expect(graph.bounds).toEqual({ width: 800, height: 400 });
  });

  it("spans every visible node in its extent", () => {
    const graph = deriveGraph(snapshot(), NO_FILTERS);
    expect(graph.extent).toEqual({ x: 0, y: 0, width: 720, height: 330 });
  });

  it("orders nodes deterministically", () => {
    const first = deriveGraph(snapshot(), NO_FILTERS);
    const second = deriveGraph(snapshot(), NO_FILTERS);
    expect(ids(second)).toEqual(ids(first));
  });
});

describe("colorSlots", () => {
  it("assigns one slot per top-level folder", () => {
    const slots = colorSlots(NODES);
    expect(slots.get("src")).toBe(slots.get("src"));
    expect(slots.get("src")).not.toBe(slots.get("packages"));
  });

  it("keeps a folder's slot when other folders are added", () => {
    // Colours are memory aids. One that moves because an unrelated directory
    // appeared is worse than no colour at all.
    const before = colorSlots(NODES).get("src");
    const after = colorSlots([...NODES, node("zzz/late.ts")]).get("src");
    expect(after).toBe(before);
  });
});

describe("curve", () => {
  it("leaves the bottom of the importer and enters the top of the import", () => {
    const path = curve(box(0, 0), box(200, 200)).path;
    expect(path.startsWith("M 60 30 ")).toBe(true);
    expect(path.endsWith(" 260 200")).toBe(true);
  });

  it("bounds the curve, including the part that bulges past both ends", () => {
    const back = curve(box(0, 300), box(0, 0));
    expect(back.y).toBeLessThanOrEqual(0);
    expect(back.y + back.height).toBeGreaterThanOrEqual(330);
  });
});
