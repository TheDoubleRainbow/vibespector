import type { GraphEdge, GraphNode, LayoutNode, Snapshot } from "@vibespector/schema";
import { filterNodes, type NodeFilters } from "../filter.js";

export interface GraphFilters extends NodeFilters {
  /** Node id of the current selection, or `null`. */
  selected: string | null;
}

/**
 * How a node relates to the current selection.
 *
 * The three-way split is what makes a click useful: "this file, what it needs,
 * and what would break if I changed it" is the question, and answering it with
 * one undifferentiated highlight throws away the direction of every edge.
 */
export type Relation = "selected" | "imports" | "importedBy" | "none";

export interface PositionedNode extends LayoutNode {
  node: GraphNode;
  /** Centre, precomputed because every label, edge end and camera target wants it. */
  cx: number;
  cy: number;
  /** Stable colour slot for the node's top-level folder. */
  colorIndex: number;
  importers: number;
  imports: number;
  relation: Relation;
}

/**
 * An edge, its curve, and the box that curve lives in.
 *
 * The box is what makes an edge cullable on the same terms as a node. Without
 * one, panning a large graph re-renders every path in the project to draw the
 * dozen that are on screen.
 */
export interface PositionedEdge {
  edge: GraphEdge;
  /** SVG path data, in layout coordinates. */
  path: string;
  x: number;
  y: number;
  width: number;
  height: number;
  relation: Relation;
}

export interface DerivedGraph {
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  bounds: { width: number; height: number };
  /**
   * The box the visible nodes actually occupy.
   *
   * Distinct from `bounds`, and it is the one the camera should frame. Filtering
   * a thousand-module project down to four leaves those four scattered across a
   * layout that is still three thousand units wide; framing the layout would
   * show a mostly-empty canvas with the answer somewhere in a corner.
   */
  extent: { x: number; y: number; width: number; height: number };
  /** Nodes in the snapshot that survived the filters. */
  matched: number;
  /**
   * Filtered nodes the layout has no position for — the modules dropped by
   * `--max-nodes`. Surfaced so the UI can say so rather than quietly drawing a
   * subset of the project as if it were all of it.
   */
  undrawn: number;
}

const EMPTY: DerivedGraph = {
  nodes: [],
  edges: [],
  bounds: { width: 0, height: 0 },
  extent: { x: 0, y: 0, width: 0, height: 0 },
  matched: 0,
  undrawn: 0,
};

/**
 * Turns a snapshot plus the current filters into exactly what gets drawn.
 *
 * Pure, and deliberately not a component. Every interesting bug in a graph UI
 * is a bug about *which* things are on screen — a node that vanished when it
 * should not have, an edge pointing at something filtered away — and those are
 * only debuggable if the answer can be computed and asserted without a browser.
 * The renderer's job is reduced to drawing this list.
 */
export function deriveGraph(
  snapshot: Snapshot | null,
  filters: GraphFilters,
): DerivedGraph {
  const layout = snapshot?.layout;
  if (snapshot === null || layout === undefined) return EMPTY;

  const matched = filterNodes(snapshot.nodes, filters);
  const colors = colorSlots(snapshot.nodes);
  const degrees = countDegrees(snapshot.edges);

  const visible = new Map<string, PositionedNode>();
  for (const node of matched) {
    const box = layout.nodes[node.id];
    if (box === undefined) continue;

    const degree = degrees.get(node.id);
    visible.set(node.id, {
      ...box,
      node,
      cx: box.x + box.width / 2,
      cy: box.y + box.height / 2,
      colorIndex: colors.get(topFolder(node)) ?? 0,
      importers: degree?.importers ?? 0,
      imports: degree?.imports ?? 0,
      relation: "none",
    });
  }

  const edges: PositionedEdge[] = [];
  for (const edge of snapshot.edges) {
    const from = visible.get(edge.from);
    const to = visible.get(edge.to);
    if (from === undefined || to === undefined) continue;
    edges.push({ edge, ...curve(from, to), relation: "none" });
  }

  applySelection(visible, edges, filters.selected);

  // Sorted by id so the DOM order is stable across re-derives. Svelte keys the
  // each-block anyway, but a stable order keeps SVG paint order stable too.
  const nodes = [...visible.values()].sort((a, b) =>
    a.node.id.localeCompare(b.node.id),
  );

  return {
    nodes,
    edges,
    bounds: layout.bounds,
    extent: extentOf(nodes),
    matched: matched.length,
    undrawn: matched.length - visible.size,
  };
}

function extentOf(nodes: readonly PositionedNode[]): DerivedGraph["extent"] {
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const node of nodes) {
    left = Math.min(left, node.x);
    top = Math.min(top, node.y);
    right = Math.max(right, node.x + node.width);
    bottom = Math.max(bottom, node.y + node.height);
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Marks the selected node, its imports and its importers.
 *
 * Only direct neighbours. Transitive reachability is the blast radius, which is
 * a different question with a different answer and belongs to diff mode in M7 —
 * showing it here would make every click on a barrel file light up the project.
 */
function applySelection(
  nodes: Map<string, PositionedNode>,
  edges: PositionedEdge[],
  selected: string | null,
): void {
  if (selected === null) return;
  const focus = nodes.get(selected);
  if (focus === undefined) return;

  focus.relation = "selected";

  for (const entry of edges) {
    if (entry.edge.from === selected) {
      entry.relation = "imports";
      mark(nodes.get(entry.edge.to), "imports");
    } else if (entry.edge.to === selected) {
      entry.relation = "importedBy";
      mark(nodes.get(entry.edge.from), "importedBy");
    }
  }
}

function mark(node: PositionedNode | undefined, relation: Relation): void {
  if (node !== undefined && node.relation === "none") node.relation = relation;
}

interface Degree {
  importers: number;
  imports: number;
}

function countDegrees(edges: readonly GraphEdge[]): Map<string, Degree> {
  const degrees = new Map<string, Degree>();
  const at = (id: string): Degree => {
    const existing = degrees.get(id);
    if (existing !== undefined) return existing;
    const created: Degree = { importers: 0, imports: 0 };
    degrees.set(id, created);
    return created;
  };

  for (const edge of edges) {
    at(edge.from).imports += 1;
    at(edge.to).importers += 1;
  }
  return degrees;
}

/**
 * Assigns each top-level directory a colour slot.
 *
 * Top-level rather than immediate parent because that is the division people
 * already carry in their heads — `src/components` and `src/components/forms`
 * being different colours says nothing, while `app` and `packages/ui` being
 * different says quite a lot. Alphabetical so a file keeps its colour as the
 * project grows, and computed over every node rather than the filtered set so
 * colours do not shuffle when you type in the search box.
 */
export function colorSlots(nodes: readonly GraphNode[]): Map<string, number> {
  const roots = [...new Set(nodes.map(topFolder))].sort((a, b) => a.localeCompare(b));
  return new Map(roots.map((root, index) => [root, index]));
}

function topFolder(node: GraphNode): string {
  if (node.folder === "") return "";
  const slash = node.folder.indexOf("/");
  return slash === -1 ? node.folder : node.folder.slice(0, slash);
}

/**
 * A cubic from the bottom of the importer to the top of the imported module.
 *
 * Vertical control points rather than a straight line, so that the direction of
 * an edge is readable from its shape alone: it always leaves downwards and
 * arrives downwards. Cycles — which a codebase has plenty of — then come out as
 * visible S-curves travelling back up the layers instead of as ambiguous
 * diagonals.
 */
export function curve(
  from: LayoutNode,
  to: LayoutNode,
): Pick<PositionedEdge, "path" | "x" | "y" | "width" | "height"> {
  const x1 = round(from.x + from.width / 2);
  const y1 = round(from.y + from.height);
  const x2 = round(to.x + to.width / 2);
  const y2 = round(to.y);

  const lift = Math.max(24, Math.abs(y2 - y1) / 2);
  const path = `M ${x1} ${y1} C ${x1} ${round(y1 + lift)}, ${x2} ${round(y2 - lift)}, ${x2} ${y2}`;

  // The control points bound the curve, so their extent bounds it too — no need
  // to sample the bezier to get a box that is never too small.
  const top = Math.min(y1, y2, y1 + lift, y2 - lift);
  const bottom = Math.max(y1, y2, y1 + lift, y2 - lift);

  return {
    path,
    x: Math.min(x1, x2),
    y: top,
    width: Math.abs(x2 - x1),
    height: bottom - top,
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
