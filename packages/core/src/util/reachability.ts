import type { EdgeKind, GraphEdge } from "@vibespector/schema";

/**
 * Edge kinds that do not carry a module into another module's bundle.
 *
 * The two exclusions are the difference between a reachability answer that is
 * useful and one that is merely large:
 *
 * - `type-only` edges are erased at build time. A module reached only by them is
 *   never loaded by anything, so it is not "reachable" in any sense that
 *   matters — and counting them manufactures cycles that do not exist.
 * - `server-action` edges are RPC. A client component calling a `'use server'`
 *   function does not pull that module into its bundle; treating it as an
 *   import draws a false picture of both the bundle and the client/server split.
 */
export const ERASED_EDGE_KINDS: ReadonlySet<EdgeKind> = new Set<EdgeKind>([
  "type-only",
  "server-action",
]);

/** `from → to[]`, with erased edges dropped. */
export function forwardIndex(
  edges: Iterable<GraphEdge>,
  skipKinds: ReadonlySet<EdgeKind> = ERASED_EDGE_KINDS,
): Map<string, string[]> {
  return index(edges, skipKinds, (edge) => [edge.from, edge.to]);
}

/** `to → from[]` — who would break if this changed. */
export function reverseIndex(
  edges: Iterable<GraphEdge>,
  skipKinds: ReadonlySet<EdgeKind> = ERASED_EDGE_KINDS,
): Map<string, string[]> {
  return index(edges, skipKinds, (edge) => [edge.to, edge.from]);
}

function index(
  edges: Iterable<GraphEdge>,
  skipKinds: ReadonlySet<EdgeKind>,
  pick: (edge: GraphEdge) => [string, string],
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const edge of edges) {
    if (skipKinds.has(edge.kind)) continue;
    const [key, value] = pick(edge);
    const bucket = map.get(key);
    if (bucket === undefined) map.set(key, [value]);
    else if (!bucket.includes(value)) bucket.push(value);
  }
  return map;
}

/**
 * Everything reachable from `roots`, roots included.
 *
 * `boundaries` names nodes that belong to a *different* graph: they are never
 * added by propagation and never traversed through, unless they are themselves
 * roots. Next's runtime split needs exactly this. A `'use client'` component is
 * where the server graph ends and a client graph begins, so a server page that
 * renders one must neither call it server code nor paint its whole subtree
 * server. Supplying it as a root of the client pass is what puts it back.
 */
export function reachableFrom(
  roots: Iterable<string>,
  outgoing: ReadonlyMap<string, readonly string[]>,
  options: { boundaries?: ReadonlySet<string> } = {},
): Set<string> {
  const boundaries = options.boundaries;
  const seen = new Set<string>();
  const queue: string[] = [];

  // Roots are seeded directly so that a root which is itself a boundary — the
  // usual case, since a `'use client'` module is both — still propagates.
  for (const root of roots) {
    if (seen.has(root)) continue;
    seen.add(root);
    queue.push(...(outgoing.get(root) ?? []));
  }

  while (queue.length > 0) {
    const id = queue.pop();
    if (id === undefined || seen.has(id)) continue;
    if (boundaries?.has(id) === true) continue;
    seen.add(id);
    for (const next of outgoing.get(id) ?? []) {
      if (!seen.has(next)) queue.push(next);
    }
  }

  return seen;
}

/**
 * Strongly connected components with more than one member, plus self-loops.
 *
 * Tarjan's algorithm, written iteratively. A recursive version is shorter and
 * blows the stack on any real repository — the recursion depth is the length of
 * the longest import chain, and a few thousand modules reach it easily.
 *
 * Each component is returned in a stable order (alphabetical, rotated to start
 * at its smallest member) so that a cycle keeps the same identity across runs
 * and an `Issue.id` built from it stays stable. Without that, dismissing a cycle
 * would stop working the next time the file list changed.
 */
export function findCycles(
  nodes: Iterable<string>,
  outgoing: ReadonlyMap<string, readonly string[]>,
): string[][] {
  const indexOf = new Map<string, number>();
  const lowLink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let counter = 0;

  for (const root of nodes) {
    if (indexOf.has(root)) continue;

    // Each frame remembers how far through its successor list it has walked, so
    // the loop can resume where a recursive call would have returned.
    const frames: Array<{ id: string; next: number }> = [{ id: root, next: 0 }];
    indexOf.set(root, counter);
    lowLink.set(root, counter);
    counter += 1;
    stack.push(root);
    onStack.add(root);

    while (frames.length > 0) {
      const frame = frames[frames.length - 1]!;
      const successors = outgoing.get(frame.id) ?? [];

      if (frame.next < successors.length) {
        const child = successors[frame.next]!;
        frame.next += 1;

        if (!indexOf.has(child)) {
          indexOf.set(child, counter);
          lowLink.set(child, counter);
          counter += 1;
          stack.push(child);
          onStack.add(child);
          frames.push({ id: child, next: 0 });
        } else if (onStack.has(child)) {
          lowLink.set(frame.id, Math.min(lowLink.get(frame.id)!, indexOf.get(child)!));
        }
        continue;
      }

      frames.pop();
      const parent = frames[frames.length - 1];
      if (parent !== undefined) {
        lowLink.set(parent.id, Math.min(lowLink.get(parent.id)!, lowLink.get(frame.id)!));
      }

      if (lowLink.get(frame.id) === indexOf.get(frame.id)) {
        const component: string[] = [];
        for (;;) {
          const member = stack.pop();
          if (member === undefined) break;
          onStack.delete(member);
          component.push(member);
          if (member === frame.id) break;
        }

        const selfLoop =
          component.length === 1 && (outgoing.get(frame.id) ?? []).includes(frame.id);
        if (component.length > 1 || selfLoop) {
          components.push(component.sort((a, b) => a.localeCompare(b)));
        }
      }
    }
  }

  return components.sort((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""));
}
