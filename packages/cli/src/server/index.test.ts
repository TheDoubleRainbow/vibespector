import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSnapshot, type Snapshot } from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { startServer, type RunningServer } from "./index.js";

const snapshot: Snapshot = parseSnapshot(
  minimalSnapshotInput({ root: "/tmp/project", project: { name: "fixture" } }),
);

let server: RunningServer;
let uiDir: string;

beforeAll(async () => {
  uiDir = await mkdtemp(join(tmpdir(), "vibespector-ui-"));
  await writeFile(join(uiDir, "index.html"), "<!doctype html><title>ui</title>", "utf8");
  await mkdir(join(uiDir, "assets"), { recursive: true });
  await writeFile(join(uiDir, "assets", "app.js"), "export const a = 1;\n", "utf8");

  // Port 0 is not used: the server picks the next free port itself, and the
  // stepping behaviour is part of what is being exercised here.
  server = await startServer({ uiDir, snapshot, port: 7900, host: "127.0.0.1" });
});

afterAll(async () => {
  await server.close();
});

const get = (path: string): Promise<Response> => fetch(`${server.url}${path}`);

describe("the API", () => {
  it("serves the snapshot verbatim", async () => {
    const response = await get("/api/snapshot");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual(snapshot);
  });

  it("reports the snapshot format it is serving", async () => {
    expect(await (await get("/api/health")).json()).toEqual({
      ok: true,
      version: snapshot.version,
    });
  });

  it("404s unknown API routes as JSON rather than falling through to the SPA", async () => {
    const response = await get("/api/nope");

    expect(response.status).toBe(404);
    // Falling through would hand the client HTML where it expected JSON, which
    // surfaces as an unrelated parse error three layers away.
    expect(response.headers.get("content-type")).toContain("application/json");
  });
});

describe("static files", () => {
  it("serves the SPA shell at the root", async () => {
    const response = await get("/");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<title>ui</title>");
  });

  it("serves assets with the right content type", async () => {
    const response = await get("/assets/app.js");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/javascript");
  });

  it("answers client-side routes with the shell", async () => {
    const response = await get("/anything/the/router/owns");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<title>ui</title>");
  });

  it("404s a missing asset instead of serving HTML for it", async () => {
    // Serving the shell here would make the browser fail to parse HTML as
    // JavaScript, which reads as a bundler bug rather than a missing file.
    expect((await get("/assets/missing.js")).status).toBe(404);
  });

  it("never escapes the UI directory", async () => {
    for (const path of [
      "/../package.json",
      "/../../package.json",
      "/%2e%2e/package.json",
      "/assets/../../package.json",
    ]) {
      expect((await get(path)).status, path).toBe(404);
    }
  });

  it("does not let a stale asset outlive the process that served it", async () => {
    // The snapshot is baked into this process, so a cached response would show
    // a previous run's codebase without saying so.
    expect((await get("/")).headers.get("cache-control")).toBe("no-cache");
  });
});

describe("binding", () => {
  it("steps to the next port when the preferred one is taken", async () => {
    const second = await startServer({ uiDir, snapshot, port: server.port, host: "127.0.0.1" });
    try {
      expect(second.port).toBe(server.port + 1);
    } finally {
      await second.close();
    }
  });
});
