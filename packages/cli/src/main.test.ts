import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "./main.js";

const repoRoot = resolve(import.meta.dirname, "../../..");

/** Captures stderr, which is where everything human-facing goes. */
function captureStderr(): { lines: () => string; restore: () => void } {
  let buffer = "";
  const spy = vi
    .spyOn(process.stderr, "write")
    .mockImplementation((chunk: string | Uint8Array) => {
      buffer += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString();
      return true;
    });

  return { lines: () => buffer, restore: () => spy.mockRestore() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("flags that are documented but not built yet", () => {
  it.each([
    ["--watch", "milestone 8"],
    ["--no-cache", "milestone 8"],
  ])("rejects %s and names the milestone it arrives in", async (flag, milestone) => {
    const stderr = captureStderr();
    const code = await main([flag]);
    stderr.restore();

    // Accepting a flag that silently does nothing is the worst outcome: the
    // user believes they filtered the output and they did not.
    expect(code).toBe(1);
    expect(stderr.lines()).toContain(milestone);
  });

});

describe("argument handling", () => {
  it("prints help and succeeds", async () => {
    const stderr = captureStderr();
    const code = await main(["--help"]);
    stderr.restore();

    expect(code).toBe(0);
    expect(stderr.lines()).toContain("vibespector scan");
  });

  it("prints its own version", async () => {
    const stderr = captureStderr();
    const code = await main(["--version"]);
    stderr.restore();

    const manifest = JSON.parse(
      await readFile(resolve(import.meta.dirname, "../package.json"), "utf8"),
    ) as { version: string };
    expect(code).toBe(0);
    expect(stderr.lines().trim()).toBe(manifest.version);
  });

  it("rejects a port that is not a port", async () => {
    for (const port of ["banana", "0", "70000", "8.5"]) {
      const stderr = captureStderr();
      const code = await main(["serve", "--port", port]);
      stderr.restore();

      expect(code, port).toBe(1);
      expect(stderr.lines()).toContain("--port must be a number");
    }
  });

  it("rejects a --max-nodes that is not a count", async () => {
    // `--max-nodes=-5` rather than a separate argument: `parseArgs` refuses to
    // guess whether a dash-leading value is an argument or the next flag, and
    // that error is its to give, not ours.
    for (const value of ["banana", "0", "-5", "12.5"]) {
      const stderr = captureStderr();
      const code = await main(["scan", `--max-nodes=${value}`]);
      stderr.restore();

      expect(code, value).toBe(1);
      expect(stderr.lines()).toContain("--max-nodes must be a positive integer");
    }
  });

  it("explains an unknown flag instead of a bare parser error", async () => {
    const stderr = captureStderr();
    const code = await main(["--nonsense"]);
    stderr.restore();

    expect(code).toBe(1);
    expect(stderr.lines()).toContain("--help");
  });
});

describe("scan", () => {
  it("writes a snapshot the schema accepts", async () => {
    const out = join(await mkdtemp(join(tmpdir(), "vibespector-scan-")), "snapshot.json");

    const stderr = captureStderr();
    const code = await main([
      "scan",
      join(repoRoot, "fixtures", "react-vite-spa"),
      "--out",
      out,
      "--quiet",
    ]);
    stderr.restore();

    expect(code).toBe(0);

    const { parseSnapshot } = await import("@vibespector/schema");
    const snapshot = parseSnapshot(JSON.parse(await readFile(out, "utf8")));
    expect(snapshot.stats.fileCount).toBe(7);
    expect(Object.keys(snapshot.layout?.nodes ?? {})).toHaveLength(7);
  });

  it("accepts --deep, and degrades to a valid snapshot without the sidecar", async () => {
    // The contract the whole sidecar design rests on: `--deep` is an
    // improvement on a snapshot that is already complete, so a machine with no
    // python must still produce one — and say in the stage report why the
    // deep pass did not run rather than failing the scan.
    const out = join(await mkdtemp(join(tmpdir(), "vibespector-deep-")), "snapshot.json");

    const stderr = captureStderr();
    const code = await main([
      "scan",
      join(repoRoot, "fixtures", "react-vite-spa"),
      "--out",
      out,
      "--deep",
      "--quiet",
    ]);
    stderr.restore();

    expect(code).toBe(0);

    const { parseSnapshot } = await import("@vibespector/schema");
    const snapshot = parseSnapshot(JSON.parse(await readFile(out, "utf8")));
    expect(snapshot.stats.fileCount).toBe(7);

    const deep = snapshot.stages.find((stage) => stage.stage === "09-deep");
    expect(deep?.ok).toBe(true);
    // Either it ran, or it explained itself. Never a failure, and never silence.
    expect(deep?.skipped === true ? deep.note : "ran").toBeTruthy();
  });

  it("draws only --max-nodes modules while still analyzing them all", async () => {
    const out = join(await mkdtemp(join(tmpdir(), "vibespector-scan-")), "snapshot.json");

    const stderr = captureStderr();
    const code = await main([
      "scan",
      join(repoRoot, "fixtures", "react-vite-spa"),
      "--out",
      out,
      "--max-nodes",
      "3",
      "--quiet",
    ]);
    stderr.restore();

    expect(code).toBe(0);

    const { parseSnapshot } = await import("@vibespector/schema");
    const snapshot = parseSnapshot(JSON.parse(await readFile(out, "utf8")));
    expect(snapshot.stats.fileCount).toBe(7);
    expect(Object.keys(snapshot.layout?.nodes ?? {})).toHaveLength(3);
  });
});

describe("doctor", () => {
  it("succeeds in an environment that can run the tool", async () => {
    const stderr = captureStderr();
    const code = await main(["doctor", repoRoot]);
    stderr.restore();

    expect(code).toBe(0);
    expect(stderr.lines()).toContain("project root");
  });
});
