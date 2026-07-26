import type { Issue, IssueType, Snapshot } from "@vibespector/schema";

/** The buckets dead-code mode renders, in the order it renders them. */
export const DEAD_CODE_TYPES: readonly IssueType[] = [
  "unused-file",
  "unused-export",
  "unused-dependency",
];

export interface DeadCodeSection {
  type: IssueType;
  title: string;
  /** One line explaining what the whole bucket means. */
  blurb: string;
  issues: Issue[];
  /** Findings in this bucket the user has already dismissed. */
  dismissed: Issue[];
}

export interface DeadCodeReport {
  sections: DeadCodeSection[];
  /** Live findings across every bucket. */
  total: number;
  /** Dismissed findings across every bucket. */
  dismissedTotal: number;
  /**
   * True when nothing in the snapshot ran the dead-code stage.
   *
   * Distinct from "found nothing": a scan where knip could not run has to say
   * so rather than render a clean bill of health it did not earn.
   */
  unavailable: boolean;
}

const TITLES: Record<string, { title: string; blurb: string }> = {
  "unused-file": {
    title: "Unused files",
    blurb:
      "Nothing imports these, no package entry reaches them, and no framework " +
      "convention claims them.",
  },
  "unused-export": {
    title: "Unused exports",
    blurb:
      "The file may still be alive. A barrel re-exporting a dead symbol is " +
      "reachable while the symbol is not — that is two lines to delete, not one.",
  },
  "unused-dependency": {
    title: "Unused dependencies",
    blurb:
      "Declared in package.json and imported by no source file. Packages a " +
      "detected framework loads on your behalf are already excluded.",
  },
};

/**
 * Groups the snapshot's findings into what dead-code mode shows.
 *
 * Pure, so the two behaviours that actually matter — that a dismissed finding
 * leaves the list without vanishing from the world, and that "we could not
 * check" never renders as "nothing to fix" — can be asserted without a browser.
 *
 * Ordering inside a bucket is by severity then path: a `warning` is something
 * to act on and an `info` is something to know, and mixing them by filename
 * puts the ones worth reading below the ones that are not.
 */
export function deriveDeadCode(
  snapshot: Snapshot | null,
  dismissedIds: ReadonlySet<string>,
): DeadCodeReport {
  if (snapshot === null) {
    return { sections: [], total: 0, dismissedTotal: 0, unavailable: true };
  }

  const stage = snapshot.stages.find((entry) => entry.stage === "05-deadcode");
  const unavailable = stage === undefined || !stage.ok || stage.skipped;

  const sections: DeadCodeSection[] = [];
  let total = 0;
  let dismissedTotal = 0;

  for (const type of DEAD_CODE_TYPES) {
    const all = snapshot.issues.filter((issue) => issue.type === type).sort(bySeverity);
    const issues = all.filter((issue) => !dismissedIds.has(issue.id));
    const dismissed = all.filter((issue) => dismissedIds.has(issue.id));

    total += issues.length;
    dismissedTotal += dismissed.length;

    const labels = TITLES[type] ?? { title: type, blurb: "" };
    sections.push({ type, ...labels, issues, dismissed });
  }

  return { sections, total, dismissedTotal, unavailable };
}

function bySeverity(a: Issue, b: Issue): number {
  return rank(b.severity) - rank(a.severity) || a.id.localeCompare(b.id);
}

function rank(severity: Issue["severity"]): number {
  return severity === "error" ? 2 : severity === "warning" ? 1 : 0;
}

/**
 * The stage note explaining why there is no report.
 *
 * Returned verbatim so the UI can print knip's own reason — an uninstalled
 * project, an exotic config — instead of a shrug. "The dead-code stage did not
 * run" is a useless sentence without the next one.
 */
export function unavailableReason(snapshot: Snapshot | null): string | undefined {
  const stage = snapshot?.stages.find((entry) => entry.stage === "05-deadcode");
  if (stage === undefined) return "This snapshot predates dead-code analysis.";
  if (!stage.ok) return stage.error?.message;
  if (stage.skipped) return stage.note;
  return undefined;
}
