import { z } from "zod";
import { gitStatusSchema } from "./git.js";

/**
 * What a file *is*.
 *
 * Deliberately orthogonal to {@link runtimeEnvSchema}: a component is a
 * component whether it renders on the server or the client. Keeping "what it is"
 * and "where it runs" separate is what lets the UI encode them as independent
 * visual channels (hue vs. saturation) instead of exploding into a combinatorial
 * palette nobody can read.
 */
export const nodeKindSchema = z.enum([
  "page",
  "layout",
  "api-route",
  "server-action",
  "middleware",
  "component",
  "hook",
  "context",
  "store",
  "util",
  "type",
  "config",
  "test",
  "story",
  "asset",
  "unknown",
]);

export type NodeKind = z.infer<typeof nodeKindSchema>;

/**
 * Where a module executes.
 *
 * `shared` means it is reachable from both a client and a server entry point —
 * in Next terms, a module with no directive that gets pulled into both graphs.
 * Those are the files where an accidental `window` reference becomes a
 * production bug, so they are worth surfacing distinctly.
 */
export const runtimeEnvSchema = z.enum(["server", "client", "shared", "unknown"]);

export type RuntimeEnv = z.infer<typeof runtimeEnvSchema>;

export const propInfoSchema = z.object({
  name: z.string(),
  /** Printed type text. May be truncated for very large structural types. */
  type: z.string(),
  optional: z.boolean(),
  defaultValue: z.string().optional(),
  /** JSDoc attached to the individual prop. */
  doc: z.string().optional(),
});

export type PropInfo = z.infer<typeof propInfoSchema>;

/**
 * How complete the extracted prop list is.
 *
 * `partial` and `unresolved` exist so the UI can say "I could not work this out"
 * instead of silently rendering an incomplete prop table. Spreads, HOCs and
 * `ComponentProps<typeof X>` all land here in v1, and quietly showing three of a
 * component's nine props would be actively misleading.
 */
export const propsResolutionSchema = z.enum(["full", "partial", "unresolved"]);

export type PropsResolution = z.infer<typeof propsResolutionSchema>;

export const symbolKindSchema = z.enum([
  "component",
  "hook",
  "function",
  "class",
  "const",
  "type",
  "interface",
  "enum",
  "unknown",
]);

export type SymbolKind = z.infer<typeof symbolKindSchema>;

export const symbolInfoSchema = z.object({
  name: z.string(),
  kind: symbolKindSchema,
  exported: z.boolean(),
  /** True for `export default`. The `name` is then the inferred local name. */
  isDefault: z.boolean().default(false),
  /** 1-based line of the declaration. */
  line: z.number().int().positive(),
  /** Leading JSDoc or `//` comment block, stripped of markers. */
  doc: z.string().optional(),
  props: z.array(propInfoSchema).optional(),
  propsResolution: propsResolutionSchema.optional(),
  /**
   * Set by the dead-code stage. `undefined` means "not analyzed", which is not
   * the same as "used" — the UI must not render unanalyzed symbols as live.
   */
  used: z.boolean().optional(),
});

export type SymbolInfo = z.infer<typeof symbolInfoSchema>;

export const nodeMetricsSchema = z.object({
  /** Number of modules importing this one. */
  inDegree: z.number().int().nonnegative(),
  /** Number of modules this one imports (first-party only). */
  outDegree: z.number().int().nonnegative(),
  /** Structural importance. Drives node size in the graph view. */
  pagerank: z.number().optional(),
  /** Chokepoint-ness — high values are refactoring hazards. Deep analysis only. */
  betweenness: z.number().optional(),
});

export type NodeMetrics = z.infer<typeof nodeMetricsSchema>;

export const nodeGitInfoSchema = z.object({
  status: gitStatusSchema.optional(),
  added: z.number().int().nonnegative().optional(),
  removed: z.number().int().nonnegative().optional(),
  /** Commits touching this file within the sampled window. */
  churn: z.number().int().nonnegative().optional(),
  /** ISO timestamp of the last commit touching this file. */
  lastModified: z.string().optional(),
});

export type NodeGitInfo = z.infer<typeof nodeGitInfoSchema>;

/**
 * Why a file counts as reachable without anything importing it.
 *
 * Every framework convention that makes a file live — `app/**\/page.tsx`,
 * `middleware.ts`, a package `main` — has to record a human-readable reason,
 * because the first question anyone asks about a dead-code report is "why is
 * this one not flagged?".
 */
export const entryPointSchema = z.object({
  reason: z.string(),
  /** Adapter id that claimed it, e.g. `next`. */
  source: z.string(),
});

export type EntryPoint = z.infer<typeof entryPointSchema>;

export const graphNodeSchema = z.object({
  /** Posix path relative to the project root. Stable, readable, naturally unique. */
  id: z.string(),
  path: z.string(),
  /** Basename including extension. */
  name: z.string(),
  /** Posix directory relative to root. `""` for files at the root. */
  folder: z.string(),
  /** Extension without the dot, lowercased. */
  ext: z.string(),

  kind: nodeKindSchema,
  runtime: runtimeEnvSchema,

  bytes: z.number().int().nonnegative().optional(),
  loc: z.number().int().nonnegative().optional(),

  /** Leading file-level comment — the "what does this do" line in the detail card. */
  doc: z.string().optional(),
  symbols: z.array(symbolInfoSchema).optional(),

  /** Bare specifiers resolved to node_modules. */
  thirdParty: z.array(z.string()).default([]),
  /** Node builtins, with or without the `node:` prefix normalised away. */
  builtin: z.array(z.string()).default([]),

  entryPoint: entryPointSchema.optional(),
  metrics: nodeMetricsSchema.optional(),
  /** Id of the detected architectural cluster. Deep analysis only. */
  cluster: z.string().optional(),
  git: nodeGitInfoSchema.optional(),
  /** Adapter that classified this node, e.g. `next`, `react`, `generic`. */
  classifiedBy: z.string().optional(),
});

export type GraphNode = z.infer<typeof graphNodeSchema>;
