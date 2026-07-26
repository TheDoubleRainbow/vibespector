import { performance } from "node:perf_hooks";
import type { StageReport } from "@vibespector/schema";
import type { AnalysisContext } from "./context.js";

/** What a stage may report about its own run. Returning nothing means "ok". */
export interface StageOutcome {
  skipped?: boolean;
  note?: string;
}

export interface Stage {
  /** Sortable id matching the filename, e.g. `02-graph`. */
  readonly id: string;
  run(ctx: AnalysisContext): Promise<StageOutcome | void>;
}

/**
 * Runs stages in order, timing each and letting each fail alone.
 *
 * The isolation is the point. knip choking on an exotic config, git being
 * absent, or the Python sidecar not existing must each cost exactly one stage —
 * the module graph is still worth looking at without them. A thrown error
 * becomes a `StageReport` the UI can render as an honest "this part did not
 * run" banner, which beats both crashing and quietly rendering a snapshot that
 * looks complete but is not.
 *
 * Stages are sequential because they genuinely depend on each other's output on
 * the shared context. Parallelism belongs inside a stage, not between them.
 */
export async function runPipeline(
  stages: readonly Stage[],
  ctx: AnalysisContext,
): Promise<StageReport[]> {
  const reports: StageReport[] = [];

  for (const stage of stages) {
    const startedAt = performance.now();

    if (ctx.options.skipStages.has(stage.id)) {
      reports.push(
        emit(ctx, {
          stage: stage.id,
          ok: true,
          skipped: true,
          durationMs: 0,
          note: "Skipped by request.",
        }),
      );
      continue;
    }

    try {
      const outcome = (await stage.run(ctx)) ?? {};
      reports.push(
        emit(ctx, {
          stage: stage.id,
          ok: true,
          skipped: outcome.skipped ?? false,
          durationMs: performance.now() - startedAt,
          ...(outcome.note === undefined ? {} : { note: outcome.note }),
        }),
      );
    } catch (error) {
      reports.push(
        emit(ctx, {
          stage: stage.id,
          ok: false,
          skipped: false,
          durationMs: performance.now() - startedAt,
          error: toErrorReport(error),
        }),
      );
    }
  }

  return reports;
}

function emit(ctx: AnalysisContext, report: StageReport): StageReport {
  ctx.options.onStage?.(report);
  return report;
}

function toErrorReport(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return {
      message: error.message,
      ...(error.stack === undefined ? {} : { stack: error.stack }),
    };
  }
  return { message: String(error) };
}
