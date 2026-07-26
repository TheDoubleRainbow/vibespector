import { z } from "zod";

/**
 * Outcome of a single pipeline stage.
 *
 * Every stage is allowed to fail alone. knip choking on an exotic config, or
 * git being absent, must degrade the snapshot rather than abort the run — the
 * module graph is still worth looking at without them. The UI reads this array
 * to show an honest banner about what it did *not* manage to compute, which is
 * strictly better than rendering a confidently incomplete picture.
 */
export const stageReportSchema = z.object({
  /** Stage id, e.g. `02-graph`. */
  stage: z.string(),
  ok: z.boolean(),
  durationMs: z.number().nonnegative(),
  /** True when the stage was intentionally not run (flag off, no git, etc.). */
  skipped: z.boolean().default(false),
  error: z
    .object({
      message: z.string(),
      stack: z.string().optional(),
    })
    .optional(),
  /** Human-readable detail — why it was skipped, what it degraded to. */
  note: z.string().optional(),
});

export type StageReport = z.infer<typeof stageReportSchema>;
