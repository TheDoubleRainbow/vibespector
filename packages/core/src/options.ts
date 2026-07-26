import { resolve } from "node:path";
import type { StageReport } from "@vibespector/schema";

/**
 * Directories that are never part of a project's own source.
 *
 * Kept as bare directory names rather than globs because both consumers need a
 * different shape — tinyglobby wants `**\/name/**`, skott wants its own pattern
 * syntax — and one list that both derive from cannot drift out of sync.
 */
export const DEFAULT_IGNORED_DIRS = [
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".git",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".vercel",
  ".cache",
  ".output",
  ".vibespector",
] as const;

/**
 * Extensions that can contain a module declaration.
 *
 * Exactly skott's supported set, and no wider. skott validates this list against
 * a fixed enum and rejects anything else, so `.mts` and `.cts` cannot be walked
 * today — and listing them here anyway would only make `01-discover` claim files
 * that `02-graph` can never turn into nodes.
 */
export const MODULE_EXTENSIONS = [
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
] as const;

/**
 * How many nodes the layout stage will position.
 *
 * Not a limit on analysis — every file stays in the snapshot, in the tree and
 * in the dead-code report. It caps the *drawing*, because a layered layout of
 * several thousand modules is both slow to compute and, once computed, a
 * hairball nobody can read. Past the cap the best-connected modules are the
 * ones worth the pixels.
 */
export const DEFAULT_MAX_NODES = 1500;

export interface AnalyzeOptions {
  /** Directory to analyze. The project root is found by walking up from here. */
  cwd?: string;
  /** Extra ignore globs, added to {@link DEFAULT_IGNORED_DIRS}. */
  ignore?: string[];
  /** Stage ids to skip, e.g. `["02-graph"]`. Mostly a testing and `doctor` hook. */
  skipStages?: string[];
  /** Ceiling on positioned nodes. See {@link DEFAULT_MAX_NODES}. */
  maxNodes?: number;
  /**
   * Run the optional Python sidecar for clusters, betweenness and cycle cuts.
   *
   * Off by default because it costs a subprocess and an install the tool does
   * not otherwise need. Everything it produces is an improvement on a snapshot
   * that is already complete without it.
   */
  deep?: boolean;
  /**
   * Compare against this ref instead of the working tree.
   *
   * `--since main` answers "what has this branch done", which is a different
   * and usually more useful question than "what have I not committed yet".
   */
  since?: string;
  /** Called as each stage finishes, so a CLI can render progress live. */
  onStage?: (report: StageReport) => void;
}

export interface ResolvedAnalyzeOptions {
  cwd: string;
  ignore: string[];
  skipStages: ReadonlySet<string>;
  maxNodes: number;
  deep: boolean;
  since: string | undefined;
  onStage: ((report: StageReport) => void) | undefined;
}

export function resolveOptions(options: AnalyzeOptions = {}): ResolvedAnalyzeOptions {
  return {
    cwd: resolve(options.cwd ?? process.cwd()),
    ignore: [...(options.ignore ?? [])],
    skipStages: new Set(options.skipStages ?? []),
    maxNodes:
      options.maxNodes === undefined || !Number.isFinite(options.maxNodes)
        ? DEFAULT_MAX_NODES
        : Math.max(0, Math.floor(options.maxNodes)),
    deep: options.deep === true,
    since: options.since === undefined || options.since === "" ? undefined : options.since,
    onStage: options.onStage,
  };
}

/** Glob form used by tinyglobby and, with the same strings, by skott. */
export function ignoreGlobs(options: ResolvedAnalyzeOptions): string[] {
  return [
    ...DEFAULT_IGNORED_DIRS.map((dir) => `**/${dir}/**`),
    ...options.ignore,
  ];
}
