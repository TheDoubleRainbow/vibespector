import type { Snapshot } from "@vibespector/schema";
import { formatDuration, info, pc, warn } from "./ui.js";

/**
 * The post-scan terminal summary.
 *
 * Stages that failed are printed before the totals, not after. A snapshot with
 * a dead stage is a partial answer, and burying that under a confident-looking
 * file count is how a user ends up trusting a picture with a hole in it.
 */
export function printReport(snapshot: Snapshot): void {
  const failed = snapshot.stages.filter((stage) => !stage.ok);
  for (const stage of failed) {
    warn(`${stage.stage} failed: ${stage.error?.message ?? "unknown error"}`);
  }

  const skipped = snapshot.stages.filter((stage) => stage.skipped);
  for (const stage of skipped) {
    info(pc.dim(`  ${stage.stage} skipped${stage.note === undefined ? "" : ` — ${stage.note}`}`));
  }

  info("");
  info(
    `  ${pc.bold(String(snapshot.stats.fileCount))} files   ` +
      `${pc.bold(String(snapshot.stats.edgeCount))} edges   ` +
      `${pc.bold(String(snapshot.stats.totalLoc))} lines` +
      (snapshot.stats.issueCount > 0
        ? `   ${pc.yellow(`${snapshot.stats.issueCount} issues`)}`
        : ""),
  );

  const name = snapshot.project.name ?? snapshot.root;
  info(pc.dim(`  ${name} · analyzed in ${formatDuration(snapshot.stats.durationMs)}`));
  info("");
}

/** Per-stage timings, for `--verbose` and for `doctor`. */
export function printStages(snapshot: Snapshot): void {
  for (const stage of snapshot.stages) {
    const mark = stage.ok ? (stage.skipped ? pc.dim("–") : pc.green("✓")) : pc.red("✗");
    const detail = stage.error?.message ?? stage.note ?? "";
    info(
      `  ${mark} ${stage.stage.padEnd(14)} ${formatDuration(stage.durationMs).padStart(7)}` +
        (detail === "" ? "" : pc.dim(`  ${detail}`)),
    );
  }
}
