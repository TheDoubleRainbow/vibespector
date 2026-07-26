import { z } from "zod";

export const issueTypeSchema = z.enum([
  "cycle",
  "unused-file",
  "unused-export",
  "unused-dependency",
  "unresolved-import",
  "boundary-violation",
]);

export type IssueType = z.infer<typeof issueTypeSchema>;

export const severitySchema = z.enum(["info", "warning", "error"]);

export type Severity = z.infer<typeof severitySchema>;

export const issueSchema = z.object({
  id: z.string(),
  type: issueTypeSchema,
  severity: severitySchema,
  /** One line, written for a human, no jargon. */
  message: z.string(),
  /** Node ids involved. For `cycle`, ordered around the loop. */
  nodes: z.array(z.string()).default([]),
  /** Symbol names involved, for symbol-level findings like `unused-export`. */
  symbols: z.array(z.string()).default([]),
  /** Which engine produced this: `skott`, `knip`, `adapter:next`, `deep`. */
  detectedBy: z.string(),
  /**
   * Why the tool believes this. Rendered verbatim in the UI.
   *
   * Non-optional by design for anything the user might act on. A dead-code
   * report that cannot explain itself gets ignored after the first false
   * positive, and then the whole feature is dead weight.
   */
  reason: z.string(),
  /**
   * How sure we are, 0..1. Below ~0.8 the UI should present the finding as a
   * suggestion to check rather than a fact.
   */
  confidence: z.number().min(0).max(1).default(1),
});

export type Issue = z.infer<typeof issueSchema>;
