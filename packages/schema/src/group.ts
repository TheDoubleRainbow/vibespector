import { z } from "zod";

/**
 * `folder` groups come straight from the directory tree and back the quick
 * filter chips.
 *
 * `cluster` groups come from community detection in the deep-analysis sidecar
 * and are the interesting ones — they are the subsystems the code actually has,
 * which frequently disagree with the subsystems the folder structure claims.
 *
 * `workspace` groups are monorepo packages.
 */
export const groupKindSchema = z.enum(["folder", "cluster", "workspace"]);

export type GroupKind = z.infer<typeof groupKindSchema>;

export const groupSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: groupKindSchema,
  /** Node ids belonging to this group. */
  nodes: z.array(z.string()).default([]),
  /**
   * Stable index used to pick a colour, so a group keeps its colour across runs
   * even as files move in and out of it.
   */
  colorIndex: z.number().int().nonnegative().optional(),
});

export type Group = z.infer<typeof groupSchema>;
