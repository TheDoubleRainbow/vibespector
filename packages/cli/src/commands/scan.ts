import { mkdir, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { analyze } from "@vibespector/core";
import type { Snapshot } from "@vibespector/schema";
import { printReport } from "../term/report.js";
import { createSpinner, formatDuration, pc, info } from "../term/ui.js";

/** Where a snapshot lives when nobody says otherwise. */
export const DEFAULT_SNAPSHOT_PATH = ".vibespector/snapshot.json";

export interface ScanOptions {
  dir: string;
  /** Absolute or cwd-relative output path. Omit to skip writing. */
  out?: string | undefined;
  /** Ceiling on how many nodes the layout stage positions. */
  maxNodes?: number | undefined;
  /** Run the optional Python sidecar for clusters, betweenness and cycle cuts. */
  deep?: boolean | undefined;
  /** Diff against this ref instead of the working tree. */
  since?: string | undefined;
  /** Extra ignore globs, on top of the built-in list. */
  ignore?: string[] | undefined;
  quiet?: boolean;
}

/**
 * Runs the pipeline, reporting each stage as it finishes.
 *
 * Stage-level progress rather than a single spinner because the stages have
 * genuinely different costs — a large repo spends most of its time in
 * `02-graph`, and a bar that says only "analyzing" for eight seconds looks
 * indistinguishable from one that has hung.
 */
export async function runScan(options: ScanOptions): Promise<Snapshot> {
  const spinner = options.quiet ? undefined : createSpinner("analyzing…");

  const snapshot = await analyze({
    cwd: options.dir,
    ...(options.maxNodes === undefined ? {} : { maxNodes: options.maxNodes }),
    ...(options.deep === undefined ? {} : { deep: options.deep }),
    ...(options.since === undefined ? {} : { since: options.since }),
    ...(options.ignore === undefined ? {} : { ignore: options.ignore }),
    onStage: (stage) => {
      spinner?.update(
        `${stage.stage}${stage.ok ? "" : " failed"} · ${formatDuration(stage.durationMs)}`,
      );
    },
  });

  spinner?.succeed(`analyzed ${snapshot.stats.fileCount} files`);
  if (options.quiet !== true) printReport(snapshot);

  if (options.out !== undefined) {
    const path = resolve(options.out);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    if (options.quiet !== true) {
      info(pc.dim(`  snapshot → ${relative(process.cwd(), path) || path}`));
      info("");
    }
  }

  return snapshot;
}
