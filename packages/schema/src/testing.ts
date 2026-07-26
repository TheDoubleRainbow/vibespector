import { SNAPSHOT_VERSION } from "./version.js";
import type { SnapshotInput } from "./snapshot.js";

/**
 * Smallest document that satisfies the schema.
 *
 * Exported from the package rather than kept in the test folder so `core` can
 * use it as a starting point in its own tests, and so any field that becomes
 * required without a default breaks here first.
 */
export function minimalSnapshotInput(
  overrides: Partial<SnapshotInput> = {},
): SnapshotInput {
  return {
    version: SNAPSHOT_VERSION,
    generatedAt: "2026-07-25T00:00:00.000Z",
    root: "/tmp/project",
    project: {},
    stats: {
      fileCount: 0,
      edgeCount: 0,
      issueCount: 0,
      totalLoc: 0,
      durationMs: 0,
    },
    ...overrides,
  };
}
