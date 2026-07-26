import { describe, expect, it } from "vitest";
import {
  SNAPSHOT_VERSION,
  SnapshotParseError,
  SnapshotVersionError,
  parseSnapshot,
  safeParseSnapshot,
} from "./index.js";
import { minimalSnapshotInput } from "./testing.js";

describe("parseSnapshot", () => {
  it("accepts a minimal document and applies array defaults", () => {
    const snapshot = parseSnapshot(minimalSnapshotInput());

    expect(snapshot.version).toBe(SNAPSHOT_VERSION);
    expect(snapshot.nodes).toEqual([]);
    expect(snapshot.edges).toEqual([]);
    expect(snapshot.groups).toEqual([]);
    expect(snapshot.issues).toEqual([]);
    expect(snapshot.stages).toEqual([]);
    expect(snapshot.frameworks).toEqual([]);
    expect(snapshot.engines).toEqual({});
    expect(snapshot.project.workspaces).toEqual([]);
  });

  it("round-trips through JSON without loss", () => {
    const original = parseSnapshot(
      minimalSnapshotInput({
        nodes: [
          {
            id: "src/app/page.tsx",
            path: "src/app/page.tsx",
            name: "page.tsx",
            folder: "src/app",
            ext: "tsx",
            kind: "page",
            runtime: "server",
            entryPoint: { reason: "Next.js App Router page", source: "next" },
          },
        ],
        edges: [
          {
            id: "src/app/page.tsx->src/lib/format.ts:import",
            from: "src/app/page.tsx",
            to: "src/lib/format.ts",
            kind: "import",
            specifier: "@/lib/format",
          },
        ],
        stats: {
          fileCount: 1,
          edgeCount: 1,
          issueCount: 0,
          totalLoc: 12,
          durationMs: 3.5,
        },
      }),
    );

    const reparsed = parseSnapshot(JSON.parse(JSON.stringify(original)));
    expect(reparsed).toEqual(original);
  });

  it("fills node array defaults so consumers never branch on undefined", () => {
    const snapshot = parseSnapshot(
      minimalSnapshotInput({
        nodes: [
          {
            id: "src/util.ts",
            path: "src/util.ts",
            name: "util.ts",
            folder: "src",
            ext: "ts",
            kind: "util",
            runtime: "shared",
          },
        ],
      }),
    );

    expect(snapshot.nodes[0]?.thirdParty).toEqual([]);
    expect(snapshot.nodes[0]?.builtin).toEqual([]);
  });

  it("reports a version mismatch before complaining about shape", () => {
    // Deliberately also malformed: the version error must win, otherwise the
    // user reads twenty field errors instead of "regenerate your snapshot".
    const future = { version: 99, nodes: "not-an-array" };

    expect(() => parseSnapshot(future)).toThrow(SnapshotVersionError);
    expect(() => parseSnapshot(future)).toThrow(/v99/);
    expect(() => parseSnapshot(future)).toThrow(/vibespector scan/);
  });

  it("rejects non-objects as a version problem, not a crash", () => {
    expect(() => parseSnapshot(null)).toThrow(SnapshotVersionError);
    expect(() => parseSnapshot("nope")).toThrow(SnapshotVersionError);
  });

  it("throws a shape error listing field paths", () => {
    const broken = minimalSnapshotInput({
      nodes: [{ id: "a" } as never],
    });

    expect(() => parseSnapshot(broken)).toThrow(SnapshotParseError);
    try {
      parseSnapshot(broken);
    } catch (error) {
      expect((error as SnapshotParseError).issues.length).toBeGreaterThan(0);
      expect((error as Error).message).toContain("nodes.0.");
    }
  });
});

describe("safeParseSnapshot", () => {
  it("returns ok for a valid document", () => {
    const result = safeParseSnapshot(minimalSnapshotInput());
    expect(result.ok).toBe(true);
  });

  it("distinguishes version failures from shape failures", () => {
    const version = safeParseSnapshot({ version: 0 });
    expect(version).toMatchObject({ ok: false, kind: "version" });

    const shape = safeParseSnapshot({
      version: SNAPSHOT_VERSION,
      root: "/tmp",
    });
    expect(shape).toMatchObject({ ok: false, kind: "shape" });
  });
});
