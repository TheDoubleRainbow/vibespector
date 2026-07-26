import { z } from "zod";

/**
 * How a file changed relative to the comparison base.
 *
 * `untracked` is kept distinct from `added` on purpose: in working-tree mode an
 * untracked file is invisible to `git diff`, so it has no line counts, and the
 * UI should say "new, never committed" rather than claiming +0/-0.
 */
export const gitStatusSchema = z.enum([
  "added",
  "modified",
  "deleted",
  "renamed",
  "untracked",
]);

export type GitStatus = z.infer<typeof gitStatusSchema>;

export const changedFileSchema = z.object({
  /** Posix path relative to the project root. Matches `GraphNode.id`. */
  path: z.string(),
  status: gitStatusSchema,
  added: z.number().int().nonnegative().default(0),
  removed: z.number().int().nonnegative().default(0),
  /** Only present when `status` is `renamed`. */
  previousPath: z.string().optional(),
});

export type ChangedFile = z.infer<typeof changedFileSchema>;

/**
 * Two files that keep getting committed together.
 *
 * This is the one coupling signal static analysis cannot see: files with no
 * import edge between them that nonetheless always change in lockstep. High
 * co-change with zero graph distance usually means a hidden contract.
 */
export const coChangePairSchema = z.object({
  a: z.string(),
  b: z.string(),
  /** Number of commits in the sampled window touching both files. */
  count: z.number().int().positive(),
});

export type CoChangePair = z.infer<typeof coChangePairSchema>;

/**
 * `working-tree` compares HEAD against uncommitted changes.
 * `since` compares an explicit ref (`--since main`, `--since HEAD~10`) against HEAD.
 * `none` means git was unavailable or the project is not a repository.
 */
export const gitModeSchema = z.enum(["working-tree", "since", "none"]);

export type GitMode = z.infer<typeof gitModeSchema>;

export const gitContextSchema = z.object({
  available: z.boolean(),
  mode: gitModeSchema,
  /** Ref the diff was taken against. Absent in `none` mode. */
  base: z.string().optional(),
  head: z.string().optional(),
  branch: z.string().optional(),
  changed: z.array(changedFileSchema).default([]),
  coChange: z.array(coChangePairSchema).default([]),
  /** Commits sampled for churn and co-change. */
  sampledCommits: z.number().int().nonnegative().default(0),
});

export type GitContext = z.infer<typeof gitContextSchema>;
