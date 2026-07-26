import type { ChangedFile, EdgeKind, GraphEdge, Snapshot } from "@vibespector/schema";

/**
 * Edge kinds that do not carry a change downstream.
 *
 * Mirrors `ERASED_EDGE_KINDS` in the core package, and for the same reasons —
 * but the consequences are sharpest here, because this is the number a reader
 * will act on:
 *
 * - A `type-only` edge is erased at build time. If you change a function's
 *   implementation, every module that imported only its *type* is unaffected.
 *   Counting those inflates a blast radius until it stops meaning anything.
 * - A `server-action` edge is an RPC. The client module never contained the
 *   action's code, so changing the action does not rebuild the client bundle.
 *   It is still a contract worth flagging — which is why those neighbours are
 *   reported separately rather than dropped.
 */
const ERASED: ReadonlySet<EdgeKind> = new Set<EdgeKind>(["type-only", "server-action"]);

/** How a node relates to the change. */
export type BlastRelation =
  /** The file itself was edited. */
  | "changed"
  /** Transitively imports something that changed, so its bundle shifts. */
  | "downstream"
  /** Reaches a change only across an RPC boundary — a contract, not a rebuild. */
  | "rpc"
  /** Reaches a change only through erased type edges. Recompiles, does not rebuild. */
  | "type"
  | "none";

export interface BlastRadius {
  /** Node id → how it relates to the change. Only non-`none` entries are present. */
  relations: Map<string, BlastRelation>;
  changed: string[];
  downstream: string[];
  rpc: string[];
  typeOnly: string[];
  /** Changed files git reported that the module graph has no node for. */
  untracked: string[];
  /** True when git ran and produced a diff. */
  available: boolean;
}

const EMPTY: BlastRadius = {
  relations: new Map(),
  changed: [],
  downstream: [],
  rpc: [],
  typeOnly: [],
  untracked: [],
  available: false,
};

/**
 * Everything downstream of the working-tree diff.
 *
 * This is the differentiator. Dependency-graph viewers are a crowded space;
 * "here is your diff projected onto the architecture, and here is everything
 * that would rebuild because of it" is not.
 *
 * Three tiers rather than one, because collapsing them produces a number that
 * is technically true and practically useless. A change to a type definition
 * "affects" every module that imports the type — but none of them ship
 * different bytes, and telling someone their two-line edit has a blast radius
 * of ninety files trains them to ignore the figure entirely.
 *
 * Pure and free of any component, so the answer can be asserted directly. Every
 * interesting bug in a view like this is a bug about *which* nodes are in the
 * set, and those are only debuggable when the set can be computed in a test.
 */
export function deriveBlastRadius(snapshot: Snapshot | null): BlastRadius {
  const git = snapshot?.git;
  if (snapshot === null || git === undefined || !git.available) return EMPTY;

  const known = new Set(snapshot.nodes.map((node) => node.id));
  const changed: string[] = [];
  const untracked: string[] = [];

  for (const file of git.changed) {
    // A deleted file is a real change, but there is nothing left to be
    // downstream *of* — its former importers are already broken, and they show
    // up as changed themselves if the deletion was done properly.
    if (known.has(file.path)) changed.push(file.path);
    else untracked.push(file.path);
  }

  const relations = new Map<string, BlastRelation>();
  for (const id of changed) relations.set(id, "changed");

  const importers = reverseIndex(snapshot.edges);

  const downstream = walk(changed, importers.runtime, relations, "downstream");
  // Computed from the runtime set as well as from the change, so a module
  // reachable both ways is reported at the tier that actually costs a rebuild.
  const settled = new Set([...changed, ...downstream]);
  const rpc = neighbours(settled, importers.rpc, relations, "rpc");
  const typeOnly = neighbours(settled, importers.type, relations, "type");

  return {
    relations,
    changed: changed.sort(),
    downstream: downstream.sort(),
    rpc: rpc.sort(),
    typeOnly: typeOnly.sort(),
    untracked: untracked.sort(),
    available: true,
  };
}

interface ReverseIndex {
  /** Edges that put the imported module into the importer's bundle. */
  runtime: Map<string, string[]>;
  rpc: Map<string, string[]>;
  type: Map<string, string[]>;
}

function reverseIndex(edges: readonly GraphEdge[]): ReverseIndex {
  const index: ReverseIndex = {
    runtime: new Map(),
    rpc: new Map(),
    type: new Map(),
  };

  for (const edge of edges) {
    const bucket =
      edge.kind === "server-action"
        ? index.rpc
        : edge.kind === "type-only"
          ? index.type
          : ERASED.has(edge.kind)
            ? index.type
            : index.runtime;

    const existing = bucket.get(edge.to);
    if (existing === undefined) bucket.set(edge.to, [edge.from]);
    else if (!existing.includes(edge.from)) existing.push(edge.from);
  }

  return index;
}

/**
 * Transitive importers, following runtime edges only.
 *
 * Nodes already carrying a relation keep it: `changed` outranks `downstream`,
 * because a file you edited is a file you edited whether or not it also happens
 * to import something else you edited.
 */
function walk(
  roots: readonly string[],
  importers: ReadonlyMap<string, readonly string[]>,
  relations: Map<string, BlastRelation>,
  relation: BlastRelation,
): string[] {
  const found: string[] = [];
  const seen = new Set(roots);
  const queue = [...roots];

  while (queue.length > 0) {
    const id = queue.pop();
    if (id === undefined) continue;
    for (const importer of importers.get(id) ?? []) {
      if (seen.has(importer)) continue;
      seen.add(importer);
      queue.push(importer);
      if (!relations.has(importer)) {
        relations.set(importer, relation);
        found.push(importer);
      }
    }
  }

  return found;
}

/**
 * Direct importers across a non-rebuilding edge, one hop only.
 *
 * One hop is the point. A client component calling a changed server action has
 * a contract to re-check; the components that render *that* component do not,
 * because nothing about their own code or bundle has moved. Following these
 * transitively would reintroduce exactly the inflation the tiers exist to
 * prevent.
 */
function neighbours(
  roots: ReadonlySet<string>,
  importers: ReadonlyMap<string, readonly string[]>,
  relations: Map<string, BlastRelation>,
  relation: BlastRelation,
): string[] {
  const found: string[] = [];

  for (const id of roots) {
    for (const importer of importers.get(id) ?? []) {
      if (relations.has(importer)) continue;
      relations.set(importer, relation);
      found.push(importer);
    }
  }

  return found;
}

/** Total lines added and removed across the diff. */
export function diffTotals(changed: readonly ChangedFile[]): {
  added: number;
  removed: number;
} {
  return changed.reduce(
    (totals, file) => ({
      added: totals.added + file.added,
      removed: totals.removed + file.removed,
    }),
    { added: 0, removed: 0 },
  );
}
