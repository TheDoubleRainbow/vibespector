import { z } from "zod";
import { SNAPSHOT_VERSION } from "./version.js";
import { snapshotSchema, type Snapshot } from "./snapshot.js";

export class SnapshotVersionError extends Error {
  override readonly name = "SnapshotVersionError";

  constructor(
    readonly found: unknown,
    readonly expected: number = SNAPSHOT_VERSION,
  ) {
    super(
      `Snapshot format v${String(found)} cannot be read by this build (expects v${expected}). ` +
        `Re-run \`vibespector scan\` to regenerate it.`,
    );
  }
}

export class SnapshotParseError extends Error {
  override readonly name = "SnapshotParseError";

  constructor(
    message: string,
    readonly issues: readonly z.core.$ZodIssue[],
  ) {
    super(message);
  }
}

/**
 * Reads the version before validating anything else.
 *
 * Order matters here. Handing a v2 document to a v1 schema produces a wall of
 * field-level complaints that say nothing useful; checking the version first
 * turns that into one sentence telling the user exactly what to do.
 */
export function parseSnapshot(input: unknown): Snapshot {
  assertVersion(input);

  const result = snapshotSchema.safeParse(input);
  if (!result.success) {
    throw new SnapshotParseError(
      `Snapshot failed validation:\n${formatIssues(result.error.issues)}`,
      result.error.issues,
    );
  }
  return result.data;
}

export type SnapshotParseResult =
  | { ok: true; snapshot: Snapshot }
  | { ok: false; error: string; kind: "version" | "shape" };

/** Non-throwing variant. The UI uses this so a bad file renders an error state. */
export function safeParseSnapshot(input: unknown): SnapshotParseResult {
  try {
    assertVersion(input);
  } catch (error) {
    return {
      ok: false,
      kind: "version",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const result = snapshotSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      kind: "shape",
      error: `Snapshot failed validation:\n${formatIssues(result.error.issues)}`,
    };
  }
  return { ok: true, snapshot: result.data };
}

function assertVersion(input: unknown): void {
  if (typeof input !== "object" || input === null) {
    throw new SnapshotVersionError(undefined);
  }
  const version = (input as { version?: unknown }).version;
  if (version !== SNAPSHOT_VERSION) {
    throw new SnapshotVersionError(version);
  }
}

function formatIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .slice(0, 20)
    .map((issue) => `  ${issue.path.join(".") || "<root>"}: ${issue.message}`)
    .join("\n");
}
