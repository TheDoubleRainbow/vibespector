import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSnapshot, type Snapshot } from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { DISMISSED_PATH, DismissedStore } from "./dismissed.js";
import { startServer, type RunningServer } from "./index.js";

let projectRoot: string;
let uiDir: string;
let server: RunningServer;
let snapshot: Snapshot;

beforeAll(async () => {
  projectRoot = await mkdtemp(join(tmpdir(), "vibespector-project-"));
  uiDir = await mkdtemp(join(tmpdir(), "vibespector-ui-"));
  await writeFile(join(uiDir, "index.html"), "<!doctype html><title>ui</title>", "utf8");

  snapshot = parseSnapshot(minimalSnapshotInput({ root: projectRoot }));
  server = await startServer({ uiDir, snapshot, port: 7930, host: "127.0.0.1" });
});

afterAll(async () => {
  await server.close();
});

const endpoint = (): string => `${server.url}/api/dismissed`;

async function post(body: unknown): Promise<Response> {
  return fetch(endpoint(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("DismissedStore", () => {
  it("treats a missing file as no dismissals", async () => {
    const store = new DismissedStore(await mkdtemp(join(tmpdir(), "vibespector-empty-")));
    expect(await store.read()).toEqual({ version: 1, dismissed: [] });
  });

  it("treats a corrupt file as no dismissals rather than failing", async () => {
    // The worst case of ignoring it is that hidden findings come back —
    // visible and recoverable. Refusing to render over it is neither.
    const root = await mkdtemp(join(tmpdir(), "vibespector-corrupt-"));
    await mkdir(join(root, ".vibespector"), { recursive: true });
    await writeFile(join(root, DISMISSED_PATH), "{ not json", "utf8");

    const store = new DismissedStore(root);
    expect((await store.read()).dismissed).toEqual([]);
  });

  it("drops entries with no id instead of carrying them forward", async () => {
    const root = await mkdtemp(join(tmpdir(), "vibespector-partial-"));
    await mkdir(join(root, ".vibespector"), { recursive: true });
    await writeFile(
      join(root, DISMISSED_PATH),
      JSON.stringify({ version: 1, dismissed: [{ note: "orphan" }, { id: "cycle:a|b" }] }),
      "utf8",
    );

    const store = new DismissedStore(root);
    expect((await store.read()).dismissed.map((entry) => entry.id)).toEqual(["cycle:a|b"]);
  });

  it("writes a file the next read agrees with", async () => {
    const root = await mkdtemp(join(tmpdir(), "vibespector-write-"));
    const store = new DismissedStore(root);

    await store.toggle("unused-file:src/Orphan.tsx", true, "kept for the demo");
    const written = JSON.parse(await readFile(join(root, DISMISSED_PATH), "utf8")) as {
      dismissed: Array<{ id: string; note?: string }>;
    };

    expect(written.dismissed).toHaveLength(1);
    expect(written.dismissed[0]).toMatchObject({
      id: "unused-file:src/Orphan.tsx",
      note: "kept for the demo",
    });
    expect((await store.read()).dismissed[0]?.id).toBe("unused-file:src/Orphan.tsx");
  });

  it("does not record the same id twice", async () => {
    const store = new DismissedStore(await mkdtemp(join(tmpdir(), "vibespector-dup-")));
    await store.toggle("unused-export:a.ts|lerp", true);
    const after = await store.toggle("unused-export:a.ts|lerp", true);

    expect(after.dismissed).toHaveLength(1);
  });

  it("restores a finding", async () => {
    const store = new DismissedStore(await mkdtemp(join(tmpdir(), "vibespector-undo-")));
    await store.toggle("unused-file:a.ts", true);
    expect((await store.toggle("unused-file:a.ts", false)).dismissed).toEqual([]);
  });
});

describe("GET /api/dismissed", () => {
  it("starts empty", async () => {
    expect(await (await fetch(endpoint())).json()).toEqual({ version: 1, dismissed: [] });
  });
});

describe("POST /api/dismissed", () => {
  it("persists to the analyzed project, not to the browser", async () => {
    // "We have looked at this and it is fine" is a fact about the codebase, so
    // it belongs beside the code where the next person will find it in review.
    const response = await post({ id: "unused-file:src/Legacy.tsx", dismissed: true });
    expect(response.status).toBe(200);

    const onDisk = JSON.parse(
      await readFile(join(projectRoot, DISMISSED_PATH), "utf8"),
    ) as { dismissed: Array<{ id: string }> };
    expect(onDisk.dismissed.map((entry) => entry.id)).toEqual([
      "unused-file:src/Legacy.tsx",
    ]);
  });

  it("returns the full new state so the client need not re-read", async () => {
    const body = (await (await post({ id: "cycle:a|b", dismissed: true })).json()) as {
      dismissed: Array<{ id: string }>;
    };
    expect(body.dismissed.map((entry) => entry.id).sort()).toEqual([
      "cycle:a|b",
      "unused-file:src/Legacy.tsx",
    ]);
  });

  it("undoes a dismissal", async () => {
    const body = (await (await post({ id: "cycle:a|b", dismissed: false })).json()) as {
      dismissed: Array<{ id: string }>;
    };
    expect(body.dismissed.map((entry) => entry.id)).toEqual(["unused-file:src/Legacy.tsx"]);
  });

  it("rejects a body with no id", async () => {
    expect((await post({ dismissed: true })).status).toBe(400);
  });

  it("rejects a body that is not JSON", async () => {
    const response = await fetch(endpoint(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{ not json",
    });
    expect(response.status).toBe(400);
  });

  it("rejects a verb it does not implement", async () => {
    expect((await fetch(endpoint(), { method: "DELETE" })).status).toBe(405);
  });

  it("cannot be told where to write", async () => {
    // The filename is fixed and derived from the snapshot's root. A traversal
    // in the id must end up as an id, never as a path.
    await post({ id: "../../escaped", dismissed: true });

    const onDisk = JSON.parse(
      await readFile(join(projectRoot, DISMISSED_PATH), "utf8"),
    ) as { dismissed: Array<{ id: string }> };
    expect(onDisk.dismissed.some((entry) => entry.id === "../../escaped")).toBe(true);
  });
});
