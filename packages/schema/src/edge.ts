import { z } from "zod";

/**
 * What kind of relationship an edge represents.
 *
 * The distinctions here are not cosmetic — they change what the graph *means*:
 *
 * - `type-only` edges vanish at build time. Including them in a blast-radius
 *   calculation would massively overstate the impact of a change.
 * - `dynamic-import` edges are real but lazy, so they are a code-splitting
 *   boundary as much as a dependency.
 * - `server-action` is an RPC, not a function call. A client component
 *   importing a `'use server'` function does not pull that module into its
 *   bundle, and treating it as a normal import would draw a false picture of
 *   both the bundle and the client/server split.
 */
export const edgeKindSchema = z.enum([
  "import",
  "dynamic-import",
  "require",
  "type-only",
  "server-action",
  "framework",
]);

export type EdgeKind = z.infer<typeof edgeKindSchema>;

export const graphEdgeSchema = z.object({
  /** `${from}->${to}:${kind}`. See `createEdgeId`. */
  id: z.string(),
  /** Node id of the importer. */
  from: z.string(),
  /** Node id of the imported module. */
  to: z.string(),
  kind: edgeKindSchema,
  /** The specifier as written in source, e.g. `@/lib/format`. */
  specifier: z.string().optional(),
  /**
   * True when the edge crosses the client/server boundary. Set by the Next
   * adapter; these are the edges worth drawing attention to.
   */
  crossesBoundary: z.boolean().optional(),
});

export type GraphEdge = z.infer<typeof graphEdgeSchema>;
