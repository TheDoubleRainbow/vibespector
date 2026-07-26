import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { EdgeKind, Snapshot } from "@vibespector/schema";
import { analyze } from "./index.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

interface Oracle {
  fileCount: number;
  workspaces?: string[];
  nodes: Record<string, unknown>;
  edges: Array<{ from: string; to: string; kind: EdgeKind; specifier?: string }>;
  thirdParty?: Record<string, string[]>;
}

/**
 * Edge kinds no stage in milestone 1 can produce.
 *
 * `server-action` is a Next-adapter finding: recognising that a `'use server'`
 * module imported from a `'use client'` module is an RPC rather than a bundle
 * dependency needs directive analysis, which lands in M4. Until then the honest
 * output is a plain import, and this map says so out loud rather than the test
 * quietly accepting any kind it is given.
 */
const PRE_ADAPTER_KIND: Partial<Record<EdgeKind, EdgeKind>> = {
  "server-action": "import",
  framework: "import",
};

async function loadOracle(fixture: string): Promise<Oracle> {
  const path = resolve(repoRoot, "fixtures", fixture, "expected.json");
  return JSON.parse(await readFile(path, "utf8")) as Oracle;
}

function analyzeFixture(fixture: string): Promise<Snapshot> {
  return analyze({ cwd: resolve(repoRoot, "fixtures", fixture) });
}

const FIXTURES = ["next-app-router", "react-vite-spa", "messy-monorepo"] as const;

describe.each(FIXTURES)("analyze(%s)", (fixture) => {
  const run = analyzeFixture(fixture);
  const oracleFor = loadOracle(fixture);

  it("finds exactly the files the oracle describes", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    expect(snapshot.nodes.map((node) => node.id).sort()).toEqual(
      Object.keys(oracle.nodes).sort(),
    );
    expect(snapshot.stats.fileCount).toBe(oracle.fileCount);
  });

  it("finds exactly the edges the oracle describes", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    const actual = snapshot.edges.map((edge) => `${edge.from} -> ${edge.to}`).sort();
    const expected = oracle.edges.map((edge) => `${edge.from} -> ${edge.to}`).sort();

    expect(actual).toEqual(expected);
  });

  it("labels each edge with the right kind", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    const byPair = new Map(
      snapshot.edges.map((edge) => [`${edge.from} -> ${edge.to}`, edge.kind]),
    );

    for (const edge of oracle.edges) {
      const pair = `${edge.from} -> ${edge.to}`;
      const expected = PRE_ADAPTER_KIND[edge.kind] ?? edge.kind;
      expect(byPair.get(pair), pair).toBe(expected);
    }
  });

  it("records the specifier as written in source", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    for (const edge of oracle.edges) {
      if (edge.specifier === undefined) continue;
      const found = snapshot.edges.find(
        (candidate) => candidate.from === edge.from && candidate.to === edge.to,
      );
      expect(found?.specifier, `${edge.from} -> ${edge.to}`).toBe(edge.specifier);
    }
  });

  it("attributes third-party imports to the importing file", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;
    if (oracle.thirdParty === undefined) return;

    for (const [path, packages] of Object.entries(oracle.thirdParty)) {
      const node = snapshot.nodes.find((candidate) => candidate.id === path);
      expect(node?.thirdParty, path).toEqual([...packages].sort());
    }
  });

  it("resolves every import it finds", async () => {
    const snapshot = await run;

    // An unresolved import is a real finding, but none of the fixtures contain
    // one. Any that appear here mean the resolver lost an edge.
    expect(
      snapshot.issues
        .filter((issue) => issue.type === "unresolved-import")
        .map((issue) => issue.message),
    ).toEqual([]);
  });

  it("produces a snapshot every stage succeeded on", async () => {
    const snapshot = await run;

    expect(snapshot.stages.map((stage) => stage.stage)).toEqual([
      "01-discover",
      "02-graph",
      "08-layout",
    ]);
    for (const stage of snapshot.stages) {
      expect(stage.error, `${stage.stage}: ${stage.error?.message}`).toBeUndefined();
      expect(stage.ok).toBe(true);
    }
  });

  it("positions every node", async () => {
    const snapshot = await run;

    expect(snapshot.layout?.engine).toBe("elkjs");
    expect(Object.keys(snapshot.layout?.nodes ?? {}).sort()).toEqual(
      snapshot.nodes.map((node) => node.id).sort(),
    );
  });

  it("keeps every node inside the reported bounds", async () => {
    const snapshot = await run;
    const layout = snapshot.layout;
    if (layout === undefined) throw new Error("no layout");

    // The UI fits the camera to `bounds` on first paint. A node outside them is
    // a node that opens off-screen with nothing pointing at it.
    for (const [id, box] of Object.entries(layout.nodes)) {
      expect(box.x, id).toBeGreaterThanOrEqual(0);
      expect(box.y, id).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, id).toBeLessThanOrEqual(layout.bounds.width + 1);
      expect(box.y + box.height, id).toBeLessThanOrEqual(layout.bounds.height + 1);
    }
  });

  it("groups every node by folder", async () => {
    const snapshot = await run;

    const grouped = new Set(
      snapshot.groups
        .filter((group) => group.kind === "folder")
        .flatMap((group) => group.nodes),
    );
    expect([...grouped].sort()).toEqual(snapshot.nodes.map((node) => node.id).sort());
  });
});

describe("analyze(messy-monorepo) workspaces", () => {
  it("maps every workspace package onto its own group", async () => {
    const snapshot = await analyzeFixture("messy-monorepo");
    const oracle = await loadOracle("messy-monorepo");

    const workspaceGroups = snapshot.groups.filter((group) => group.kind === "workspace");

    expect(workspaceGroups.map((group) => group.label).sort()).toEqual([
      "@fixture/core",
      "@fixture/ui",
      "@fixture/web",
    ]);

    // The oracle names directories; the snapshot names packages. They line up
    // when each group holds exactly the nodes living under its directory.
    for (const dir of oracle.workspaces ?? []) {
      const expected = snapshot.nodes
        .map((node) => node.id)
        .filter((id) => id.startsWith(`${dir}/`))
        .sort();
      expect(expected.length, dir).toBeGreaterThan(0);
      expect(
        workspaceGroups.some(
          (group) => JSON.stringify(group.nodes) === JSON.stringify(expected),
        ),
        `no workspace group covers ${dir}`,
      ).toBe(true);
    }
  });

  it("reports the declared workspace globs", async () => {
    const snapshot = await analyzeFixture("messy-monorepo");
    expect(snapshot.project.workspaces).toEqual(["packages/*", "apps/*"]);
  });
});
