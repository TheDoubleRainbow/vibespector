import { safeParseSnapshot, type Snapshot } from "@vibespector/schema";

export interface SnapshotStore {
  status: "loading" | "ready" | "error";
  snapshot: Snapshot | null;
  error: string | null;
}

export const snapshotStore = $state<SnapshotStore>({
  status: "loading",
  snapshot: null,
  error: null,
});

/**
 * Fetches and validates the snapshot the CLI is serving.
 *
 * `safeParseSnapshot` rather than `parseSnapshot`: a version or shape mismatch
 * has to become a rendered error state, not an exception in a mount handler
 * that leaves a blank page and a console nobody opened. The parser already
 * distinguishes "regenerate your snapshot" from "this document is malformed",
 * and both are worth showing verbatim.
 */
export async function loadSnapshot(url = "/api/snapshot"): Promise<void> {
  snapshotStore.status = "loading";
  snapshotStore.error = null;

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The server answered ${response.status} for ${url}.`);
    }

    const result = safeParseSnapshot(await response.json());
    if (!result.ok) {
      snapshotStore.status = "error";
      snapshotStore.error = result.error;
      return;
    }

    snapshotStore.snapshot = result.snapshot;
    snapshotStore.status = "ready";
  } catch (cause) {
    snapshotStore.status = "error";
    snapshotStore.error = cause instanceof Error ? cause.message : String(cause);
  }
}
