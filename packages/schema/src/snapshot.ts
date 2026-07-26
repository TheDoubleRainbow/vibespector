import { z } from "zod";
import { SNAPSHOT_VERSION } from "./version.js";
import { graphNodeSchema } from "./node.js";
import { graphEdgeSchema } from "./edge.js";
import { groupSchema } from "./group.js";
import { issueSchema } from "./issue.js";
import { gitContextSchema } from "./git.js";
import { layoutSchema } from "./layout.js";
import { stageReportSchema } from "./stage.js";

export const projectInfoSchema = z.object({
  name: z.string().optional(),
  version: z.string().optional(),
  /** Detected from lockfile: `pnpm`, `npm`, `yarn`, `bun`. */
  packageManager: z.string().optional(),
  /** Workspace globs, when the root is a monorepo. */
  workspaces: z.array(z.string()).default([]),
});

export type ProjectInfo = z.infer<typeof projectInfoSchema>;

export const detectedFrameworkSchema = z.object({
  /** Adapter id, e.g. `next`. */
  id: z.string(),
  /** 0..1. Adapters are composed in descending confidence order. */
  confidence: z.number().min(0).max(1),
  /** Installed version of the framework, when determinable. */
  version: z.string().optional(),
});

export type DetectedFramework = z.infer<typeof detectedFrameworkSchema>;

export const snapshotStatsSchema = z.object({
  fileCount: z.number().int().nonnegative(),
  edgeCount: z.number().int().nonnegative(),
  issueCount: z.number().int().nonnegative(),
  totalLoc: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative(),
});

export type SnapshotStats = z.infer<typeof snapshotStatsSchema>;

/**
 * The single document produced by `@vibespector/core` and consumed by the UI.
 *
 * This is the entire contract between the two halves of the tool. The engine
 * knows nothing about rendering; the UI never touches a filesystem. Everything
 * else — `vibespector json` in CI, diffing two snapshots from different commits,
 * rewriting either half independently — falls out of holding that line.
 */
export const snapshotSchema = z.object({
  version: z.literal(SNAPSHOT_VERSION),
  /** ISO timestamp. */
  generatedAt: z.string(),
  /** Absolute path of the analyzed project root. */
  root: z.string(),

  project: projectInfoSchema,
  frameworks: z.array(detectedFrameworkSchema).default([]),
  /** Versions of everything that shaped this snapshot: node, skott, knip, ts, self. */
  engines: z.record(z.string(), z.string()).default({}),

  nodes: z.array(graphNodeSchema).default([]),
  edges: z.array(graphEdgeSchema).default([]),
  groups: z.array(groupSchema).default([]),
  issues: z.array(issueSchema).default([]),

  git: gitContextSchema.optional(),
  layout: layoutSchema.optional(),

  stages: z.array(stageReportSchema).default([]),
  stats: snapshotStatsSchema,
});

export type Snapshot = z.infer<typeof snapshotSchema>;

/** Input shape accepted by the parser, before defaults are applied. */
export type SnapshotInput = z.input<typeof snapshotSchema>;
