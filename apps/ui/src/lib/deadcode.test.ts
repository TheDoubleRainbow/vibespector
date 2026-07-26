import { describe, expect, it } from "vitest";
import type { Issue, Snapshot } from "@vibespector/schema";
import { parseSnapshot } from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { deriveDeadCode, unavailableReason } from "./deadcode.js";

function issue(overrides: Partial<Issue> & Pick<Issue, "id" | "type">): Issue {
  return {
    severity: "warning",
    message: "something is unused",
    nodes: [],
    symbols: [],
    detectedBy: "knip",
    reason: "Nothing imports it.",
    confidence: 1,
    ...overrides,
  };
}

const RAN = { stage: "05-deadcode", ok: true, durationMs: 4, skipped: false };

function snapshotWith(
  issues: Issue[],
  stages: Snapshot["stages"] = [RAN as Snapshot["stages"][number]],
): Snapshot {
  return parseSnapshot(minimalSnapshotInput({ issues, stages }));
}

const ISSUES = [
  issue({ id: "unused-file:a.ts", type: "unused-file", nodes: ["a.ts"] }),
  issue({
    id: "unused-export:b.ts|lerp",
    type: "unused-export",
    nodes: ["b.ts"],
    symbols: ["lerp"],
  }),
  issue({
    id: "unused-export:c.ts|Role",
    type: "unused-export",
    severity: "info",
    nodes: ["c.ts"],
    symbols: ["Role"],
  }),
  issue({ id: "unused-dependency:lodash", type: "unused-dependency", symbols: ["lodash"] }),
  // Not dead code — must never appear in this report.
  issue({ id: "cycle:x.ts|y.ts", type: "cycle", severity: "info", nodes: ["x.ts", "y.ts"] }),
];

describe("deriveDeadCode", () => {
  it("splits findings into the three buckets and ignores everything else", () => {
    const report = deriveDeadCode(snapshotWith(ISSUES), new Set());

    expect(report.sections.map((section) => section.type)).toEqual([
      "unused-file",
      "unused-export",
      "unused-dependency",
    ]);
    // The cycle is a real finding and not deletable code; it belongs elsewhere.
    expect(report.total).toBe(4);
  });

  it("puts warnings above information inside a bucket", () => {
    // An `info` is something to know and a `warning` is something to do. Sorting
    // by path would bury the actionable ones under the ones that are not.
    const report = deriveDeadCode(snapshotWith(ISSUES), new Set());
    const exports_ = report.sections.find((section) => section.type === "unused-export");

    expect(exports_?.issues.map((entry) => entry.severity)).toEqual(["warning", "info"]);
  });

  it("moves a dismissed finding aside without discarding it", () => {
    const report = deriveDeadCode(snapshotWith(ISSUES), new Set(["unused-file:a.ts"]));
    const files = report.sections.find((section) => section.type === "unused-file");

    expect(files?.issues).toHaveLength(0);
    expect(files?.dismissed.map((entry) => entry.id)).toEqual(["unused-file:a.ts"]);
    expect(report.total).toBe(3);
    expect(report.dismissedTotal).toBe(1);
  });

  it("ignores a dismissal for a finding that no longer exists", () => {
    // The file was deleted, so the finding is gone. A stale entry must not
    // change any count.
    const report = deriveDeadCode(snapshotWith(ISSUES), new Set(["unused-file:gone.ts"]));
    expect(report.total).toBe(4);
    expect(report.dismissedTotal).toBe(0);
  });

  it("reports a skipped stage as unavailable rather than as a clean bill of health", () => {
    // The distinction the whole feature's credibility rests on. "knip could not
    // run" rendered as "nothing to delete" is the tool lying with a green tick.
    const skipped = snapshotWith([], [
      { ...RAN, skipped: true, note: "knip could not run — no config" },
    ] as Snapshot["stages"]);

    expect(deriveDeadCode(skipped, new Set()).unavailable).toBe(true);
  });

  it("reports a failed stage as unavailable", () => {
    const failed = snapshotWith([], [
      { ...RAN, ok: false, error: { message: "boom" } },
    ] as Snapshot["stages"]);

    expect(deriveDeadCode(failed, new Set()).unavailable).toBe(true);
  });

  it("reports a snapshot that predates the stage as unavailable", () => {
    expect(deriveDeadCode(snapshotWith([], []), new Set()).unavailable).toBe(true);
  });

  it("is not unavailable merely because it found nothing", () => {
    const clean = deriveDeadCode(snapshotWith([]), new Set());
    expect(clean.unavailable).toBe(false);
    expect(clean.total).toBe(0);
  });

  it("handles a snapshot that has not loaded", () => {
    expect(deriveDeadCode(null, new Set()).unavailable).toBe(true);
  });
});

describe("unavailableReason", () => {
  it("passes the stage's own note through verbatim", () => {
    // "The dead-code stage did not run" is a useless sentence without the next
    // one, and the next one is knip's, not ours.
    const skipped = snapshotWith([], [
      { ...RAN, skipped: true, note: "knip could not run — Cannot find module 'vite'" },
    ] as Snapshot["stages"]);

    expect(unavailableReason(skipped)).toContain("Cannot find module 'vite'");
  });

  it("passes a stage error through", () => {
    const failed = snapshotWith([], [
      { ...RAN, ok: false, error: { message: "heap out of memory" } },
    ] as Snapshot["stages"]);

    expect(unavailableReason(failed)).toBe("heap out of memory");
  });

  it("says nothing when the stage ran", () => {
    expect(unavailableReason(snapshotWith([]))).toBeUndefined();
  });
});
