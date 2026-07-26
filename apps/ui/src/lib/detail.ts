import type {
  EdgeKind,
  GraphEdge,
  GraphNode,
  Issue,
  Snapshot,
  SymbolInfo,
} from "@vibespector/schema";

export interface Neighbour {
  /** Node id at the other end. */
  id: string;
  /** The node itself, when it is in the snapshot. */
  node: GraphNode | undefined;
  kind: EdgeKind;
  /** The specifier as written in source, when the parser recorded one. */
  specifier: string | undefined;
  crossesBoundary: boolean;
}

export interface Detail {
  node: GraphNode;
  /** Modules this one imports. */
  imports: Neighbour[];
  /** Modules that import this one — who breaks if it changes. */
  importedBy: Neighbour[];
  /** Exported symbols, components first. */
  symbols: SymbolInfo[];
  /** Findings naming this file. */
  issues: Issue[];
}

/**
 * Everything the detail drawer shows about one file.
 *
 * Pure and separate from the component, for the same reason `derive.ts` is: the
 * interesting bugs in a panel like this are about *which* neighbours it lists —
 * an importer that should have been an importee, a `type-only` edge counted as
 * a real dependency — and those are only debuggable if the answer can be
 * asserted without rendering anything.
 *
 * Returns `null` rather than an empty shape when nothing is selected, so the
 * component has one branch instead of a drawer full of blanks.
 */
export function deriveDetail(
  snapshot: Snapshot | null,
  selected: string | null,
): Detail | null {
  if (snapshot === null || selected === null) return null;

  const node = snapshot.nodes.find((candidate) => candidate.id === selected);
  if (node === undefined) return null;

  const byId = new Map(snapshot.nodes.map((entry) => [entry.id, entry]));

  const imports: Neighbour[] = [];
  const importedBy: Neighbour[] = [];

  for (const edge of snapshot.edges) {
    if (edge.from === selected) imports.push(toNeighbour(edge, edge.to, byId));
    if (edge.to === selected) importedBy.push(toNeighbour(edge, edge.from, byId));
  }

  return {
    node,
    imports: imports.sort(byPath),
    importedBy: importedBy.sort(byPath),
    symbols: orderSymbols(node.symbols ?? []),
    issues: snapshot.issues.filter((issue) => issue.nodes.includes(selected)),
  };
}

function toNeighbour(
  edge: GraphEdge,
  id: string,
  byId: ReadonlyMap<string, GraphNode>,
): Neighbour {
  return {
    id,
    node: byId.get(id),
    kind: edge.kind,
    specifier: edge.specifier,
    crossesBoundary: edge.crossesBoundary === true,
  };
}

function byPath(a: Neighbour, b: Neighbour): number {
  return a.id.localeCompare(b.id);
}

/**
 * Components first, then hooks, then everything else alphabetically within its
 * kind.
 *
 * A component's props are the reason anyone opened this panel; burying it under
 * three exported constants because they were declared higher in the file makes
 * the drawer answer a question nobody asked first.
 */
function orderSymbols(symbols: readonly SymbolInfo[]): SymbolInfo[] {
  return [...symbols].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
}

function rank(symbol: SymbolInfo): number {
  if (symbol.kind === "component") return 0;
  if (symbol.kind === "hook") return 1;
  if (symbol.kind === "type" || symbol.kind === "interface") return 3;
  return 2;
}

/**
 * A short human label for an edge kind.
 *
 * `type-only` and `server-action` are the two worth spelling out: one vanishes
 * at build time and the other is a network call, and a reader scanning an
 * import list has no other way to tell either from an ordinary dependency.
 */
export function edgeLabel(kind: EdgeKind): string | undefined {
  switch (kind) {
    case "type-only":
      return "type";
    case "dynamic-import":
      return "lazy";
    case "server-action":
      return "rpc";
    case "require":
      return "require";
    case "framework":
      return "framework";
    default:
      return undefined;
  }
}
