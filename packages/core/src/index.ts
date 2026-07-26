import { performance } from "node:perf_hooks";
import {
  SNAPSHOT_VERSION,
  parseSnapshot,
  type Snapshot,
  type StageReport,
} from "@vibespector/schema";
import { createContext, type AnalysisContext } from "./context.js";
import { resolveOptions, type AnalyzeOptions } from "./options.js";
import { runPipeline, type Stage } from "./pipeline.js";
import { discoverStage, findProjectRoot } from "./stages/01-discover.js";
import { graphStage } from "./stages/02-graph.js";
import { frameworkStage } from "./stages/03-framework.js";
import { symbolsStage } from "./stages/04-symbols.js";
import { deadCodeStage } from "./stages/05-deadcode.js";
import { gitStage } from "./stages/06-git.js";
import { metricsStage } from "./stages/07-metrics.js";
import { layoutStage } from "./stages/08-layout.js";
import { deepStage } from "./stages/09-deep.js";

export type {
  AnalysisContext,
  PackageJsonLike,
  TsconfigInfo,
  WorkspacePackage,
} from "./context.js";
export type { AnalyzeOptions, ResolvedAnalyzeOptions } from "./options.js";
export type { Stage, StageOutcome } from "./pipeline.js";
export {
  DEFAULT_IGNORED_DIRS,
  DEFAULT_MAX_NODES,
  MODULE_EXTENSIONS,
} from "./options.js";
export { findProjectRoot } from "./stages/01-discover.js";

/** Every stage, in run order. Later milestones append rather than reorder. */
export const STAGES: readonly Stage[] = [
  discoverStage,
  graphStage,
  frameworkStage,
  symbolsStage,
  deadCodeStage,
  gitStage,
  metricsStage,
  layoutStage,
  deepStage,
];

/**
 * Analyzes a project directory and returns a snapshot.
 *
 * The result is run through `parseSnapshot` before being returned, so a bug in
 * a stage surfaces here as a validation error instead of as a snapshot that
 * looks fine until the UI tries to render it.
 */
export async function analyze(options: AnalyzeOptions = {}): Promise<Snapshot> {
  const startedAt = performance.now();
  const resolved = resolveOptions(options);
  const root = await findProjectRoot(resolved.cwd);
  const ctx = createContext(root, resolved);

  ctx.engines["node"] = process.versions.node;

  const stages = await runPipeline(STAGES, ctx);

  return parseSnapshot(toSnapshotInput(ctx, stages, performance.now() - startedAt));
}

function toSnapshotInput(
  ctx: AnalysisContext,
  stages: StageReport[],
  durationMs: number,
): unknown {
  const nodes = [...ctx.nodes.values()].sort((a, b) => a.id.localeCompare(b.id));
  const edges = [...ctx.edges.values()].sort((a, b) => a.id.localeCompare(b.id));

  return {
    version: SNAPSHOT_VERSION,
    generatedAt: new Date().toISOString(),
    root: ctx.root,
    project: ctx.project,
    frameworks: ctx.frameworks,
    engines: ctx.engines,
    nodes,
    edges,
    groups: [...ctx.groups.values()],
    issues: ctx.issues,
    ...(ctx.git === undefined ? {} : { git: ctx.git }),
    ...(ctx.layout === undefined ? {} : { layout: ctx.layout }),
    stages,
    stats: {
      fileCount: nodes.length,
      edgeCount: edges.length,
      issueCount: ctx.issues.length,
      totalLoc: nodes.reduce((total, node) => total + (node.loc ?? 0), 0),
      durationMs,
    },
  };
}
