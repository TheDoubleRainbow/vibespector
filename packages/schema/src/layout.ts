import { z } from "zod";

export const layoutNodeSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export type LayoutNode = z.infer<typeof layoutNodeSchema>;

export const layoutEngineSchema = z.enum(["elkjs", "graphviz", "none"]);

export type LayoutEngine = z.infer<typeof layoutEngineSchema>;

/**
 * Precomputed node positions.
 *
 * Layout is computed once, server-side, and shipped with the snapshot. The UI
 * never runs a force simulation. Two reasons, both load-bearing:
 *
 * 1. The graph looks identical every time you open it. Building a mental map of
 *    a codebase is impossible if the picture rearranges itself on each visit.
 * 2. Nothing competes with GSAP for control of node positions, so every bit of
 *    motion in the UI is intentional rather than emergent.
 *
 * Optional because a snapshot is still useful without it — `vibespector json`
 * in CI has no reason to pay for layout.
 */
export const layoutSchema = z.object({
  engine: layoutEngineSchema,
  /** Engine-specific algorithm name, e.g. `layered`, `sfdp`. */
  algorithm: z.string(),
  bounds: z.object({
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
  }),
  /** Keyed by node id. Nodes absent from this map are not positioned. */
  nodes: z.record(z.string(), layoutNodeSchema),
});

export type Layout = z.infer<typeof layoutSchema>;
