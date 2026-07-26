import type { SourceFile } from "ts-morph";
import {
  createEdgeId,
  type GraphEdge,
  type GraphNode,
  type NodeKind,
  type RuntimeEnv,
} from "@vibespector/schema";
import type { AnalysisContext } from "../../context.js";
import { forwardIndex, reachableFrom } from "../../util/reachability.js";
import { classifyByConvention, isHook } from "../conventions.js";
import type {
  EntryPointRule,
  FileRef,
  FrameworkAdapter,
  IgnoreRule,
  SourceLookup,
} from "../types.js";
import { readDirective, type Directive } from "./directives.js";
import { routeFileOf } from "./routes.js";

/**
 * The adapter that makes the tool Next-aware.
 *
 * Two things here are not available to any general-purpose module-graph tool,
 * and they are the reason this adapter exists:
 *
 * 1. **Convention files are alive.** `app/page.tsx`, `layout.tsx`, `route.ts`
 *    and `middleware.ts` have no importers and never will. See `routes.ts`.
 * 2. **A `'use client'` boundary splits the graph in two.** Where a module runs
 *    is not a property of the module — it is a property of which entry point
 *    reaches it, propagated across import edges. That also decides which import
 *    edges are really RPC calls.
 */
export const nextAdapter: FrameworkAdapter = {
  id: "next",
  extends: "react",

  async detect(ctx: AnalysisContext): Promise<number> {
    const pkg = ctx.packageJson;
    if (pkg === undefined) return 0;

    const declared =
      pkg.dependencies?.["next"] ??
      pkg.devDependencies?.["next"] ??
      pkg.peerDependencies?.["next"];
    if (declared === undefined) return 0;

    // A `next` dependency plus a router directory is as certain as detection
    // gets; the dependency alone still beats every other adapter, because
    // nothing installs Next by accident.
    const hasRouter = [...ctx.nodes.keys()].some(
      (id) => routeFileOf(id) !== undefined && !/^next\.config\./.test(id),
    );
    return hasRouter ? 0.98 : 0.9;
  },

  entryPoints(ctx: AnalysisContext): Promise<EntryPointRule[]> {
    const rules: EntryPointRule[] = [];
    for (const id of ctx.nodes.keys()) {
      const route = routeFileOf(id);
      if (route !== undefined) rules.push({ path: id, reason: route.reason });
    }
    return Promise.resolve(rules);
  },

  /**
   * Convention files are excluded from dead-code analysis by name.
   *
   * Redundant with `entryPoints` in the normal case, and deliberately so.
   * Entry-point reachability keeps a file alive only if the reachability pass
   * ran and agreed; this is a flat statement that a Next route is never dead,
   * which survives a graph that came out wrong for some unrelated reason.
   */
  deadCodeIgnores(ctx: AnalysisContext): Promise<IgnoreRule[]> {
    const rules: IgnoreRule[] = [];
    for (const id of ctx.nodes.keys()) {
      const route = routeFileOf(id);
      if (route === undefined) continue;
      rules.push({
        pattern: id,
        reason: `${route.reason} — Next loads this by filename, so nothing imports it.`,
      });
    }
    return Promise.resolve(rules);
  },

  /**
   * `react-dom` is the case the fixture calls out: declared, required, and
   * imported by no source file in a Next project, because Next imports it
   * itself. `react` is listed for the same reason under the new JSX transform.
   */
  impliedDependencies(): string[] {
    return ["next", "react", "react-dom"];
  },

  classify(file: FileRef, sf: SourceFile | undefined): NodeKind | undefined {
    const route = routeFileOf(file.id);
    if (route !== undefined) return route.kind;

    // A `'use server'` module is neither a util nor an API route: it is a set of
    // functions the client calls over the wire, which is a third thing and gets
    // its own kind.
    if (readDirective(sf) === "use server") return "server-action";

    const byConvention = classifyByConvention(file, sf);
    if (byConvention !== undefined) return byConvention;

    if (isHook(file, sf)) return "hook";
    if (file.ext === "tsx" || file.ext === "jsx") return "component";

    return undefined;
  },

  enrich(): Partial<GraphNode> {
    return {};
  },

  refine(ctx: AnalysisContext, sources: SourceLookup): void {
    const directives = new Map<string, Directive>();
    for (const id of ctx.nodes.keys()) {
      const directive = readDirective(sources.get(id));
      if (directive !== undefined) directives.set(id, directive);
    }

    assignRuntimes(ctx, directives);
    reclassifyServerActions(ctx, directives);
    markBoundaryEdges(ctx);
  },
};

/**
 * Works out where each module runs.
 *
 * The algorithm is the one Next itself implements. Directives are roots:
 * `'use client'` starts a client graph, `'use server'` is server by definition.
 * Convention files with no directive are server roots — that is what makes a
 * server component a server component. Everything else inherits from whatever
 * reaches it.
 *
 * Propagation stops *at* a module carrying its own directive rather than
 * passing through it. That is the whole point of a boundary: a server page
 * importing a `'use client'` component must not paint that component's entire
 * subtree as server code.
 *
 * A module reached by neither graph keeps `unknown`. It is unreachable, so it
 * runs nowhere, and calling it `server` because most code is would be inventing
 * a fact about dead code — the one place in this tool where a confident guess
 * is most expensive.
 */
function assignRuntimes(
  ctx: AnalysisContext,
  directives: ReadonlyMap<string, Directive>,
): void {
  const clientRoots: string[] = [];
  const serverRoots: string[] = [];

  for (const [id, node] of ctx.nodes) {
    const directive = directives.get(id);
    if (directive === "use client") {
      clientRoots.push(id);
      continue;
    }
    if (directive === "use server") {
      serverRoots.push(id);
      continue;
    }
    // Convention files and the config are entered by the framework on the
    // server. `metadata`, `generateStaticParams` and the rest all live here.
    if (routeFileOf(id) !== undefined || node.kind === "config") serverRoots.push(id);
  }

  const outgoing = forwardIndex(ctx.edges.values());
  const boundaries = new Set(directives.keys());

  const client = reachableFrom(clientRoots, outgoing, { boundaries });
  const server = reachableFrom(serverRoots, outgoing, { boundaries });

  for (const [id, node] of ctx.nodes) {
    node.runtime = runtimeOf(client.has(id), server.has(id));
  }
}

/**
 * `shared` is not a fudge for "we are not sure" — it is a distinct and worse
 * situation than either alternative. A module pulled into both graphs is where
 * an accidental `window` reference becomes a production error that only fires
 * during server rendering, so those files are worth surfacing on their own.
 */
function runtimeOf(isClient: boolean, isServer: boolean): RuntimeEnv {
  if (isClient && isServer) return "shared";
  if (isClient) return "client";
  if (isServer) return "server";
  return "unknown";
}

/**
 * Relabels client → `'use server'` imports as the RPC calls they are.
 *
 * This is risk #1 in PLAN §7, and it is the one place a plain module graph is
 * actively misleading rather than merely incomplete. `import { saveUser } from
 * "@/app/actions"` inside a client component does not put `actions.ts` in the
 * browser bundle; the bundler replaces it with a fetch. Counting it as an
 * import overstates the client bundle and, worse, makes a change to a server
 * action look like it rebuilds half the front end.
 *
 * Edge ids embed the kind, so the edge is re-keyed rather than mutated in
 * place — leaving a `:import` id on a `server-action` edge would break every
 * consumer that trusts the two agree.
 */
function reclassifyServerActions(
  ctx: AnalysisContext,
  directives: ReadonlyMap<string, Directive>,
): void {
  for (const edge of [...ctx.edges.values()]) {
    if (edge.kind === "type-only") continue;
    if (directives.get(edge.to) !== "use server") continue;

    const from = ctx.nodes.get(edge.from);
    if (from?.runtime !== "client") continue;

    ctx.edges.delete(edge.id);
    const replaced: GraphEdge = {
      ...edge,
      id: createEdgeId(edge.from, edge.to, "server-action"),
      kind: "server-action",
      crossesBoundary: true,
    };
    ctx.edges.set(replaced.id, replaced);
  }
}

/**
 * Flags every edge whose two ends run in different places.
 *
 * Not only the RPC ones: a server component rendering a client component is the
 * boundary too, and it is the line a reader most often wants to find — "where
 * does my app stop being server-rendered" is answered by exactly this set of
 * edges.
 */
function markBoundaryEdges(ctx: AnalysisContext): void {
  for (const edge of ctx.edges.values()) {
    const from = ctx.nodes.get(edge.from)?.runtime;
    const to = ctx.nodes.get(edge.to)?.runtime;
    if (from === undefined || to === undefined) continue;
    if (from === "unknown" || to === "unknown") continue;
    if (from === to) continue;
    edge.crossesBoundary = true;
  }
}
