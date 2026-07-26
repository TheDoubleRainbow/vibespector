import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type {
  EdgeKind,
  NodeKind,
  PropsResolution,
  RuntimeEnv,
  Snapshot,
} from "@vibespector/schema";
import { analyze } from "./index.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

interface OracleProp {
  name: string;
  optional: boolean;
  defaultValue?: string;
  doc?: string;
}

interface Oracle {
  fileCount: number;
  workspaces?: string[];
  frameworks?: Array<{ id: string; minConfidence: number }>;
  entryPoints?: Array<{ path: string; reason: string }>;
  nodes: Record<string, { kind: NodeKind; runtime: RuntimeEnv }>;
  edges: Array<{
    from: string;
    to: string;
    kind: EdgeKind;
    specifier?: string;
    crossesBoundary?: boolean;
  }>;
  thirdParty?: Record<string, string[]>;
  issues?: {
    cycle?: string[][];
    unusedFiles?: string[];
    unusedExports?: Array<{ path: string; symbol: string }>;
    unusedDependencies?: string[];
  };
  props?: Record<
    string,
    {
      symbol: string;
      resolution: PropsResolution;
      doc?: string;
      props: OracleProp[];
    }
  >;
}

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
      expect(byPair.get(pair), pair).toBe(edge.kind);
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
      "03-framework",
      "04-symbols",
      "05-deadcode",
      "06-git",
      "07-metrics",
      "08-layout",
      "09-deep",
    ]);
    for (const stage of snapshot.stages) {
      expect(stage.error, `${stage.stage}: ${stage.error?.message}`).toBeUndefined();
      expect(stage.ok).toBe(true);
    }

    // `09-deep` is opt-in, so a default scan must record it as deliberately
    // skipped rather than failed — and say how to turn it on.
    const deep = snapshot.stages.find((stage) => stage.stage === "09-deep");
    expect(deep?.skipped).toBe(true);
    expect(deep?.note).toContain("--deep");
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

  it("detects the frameworks the oracle names, and no others", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    for (const wanted of oracle.frameworks ?? []) {
      const found = snapshot.frameworks.find((entry) => entry.id === wanted.id);
      expect(found, wanted.id).toBeDefined();
      expect(found?.confidence, wanted.id).toBeGreaterThanOrEqual(wanted.minConfidence);
    }

    expect(snapshot.frameworks.map((entry) => entry.id).sort()).toEqual(
      (oracle.frameworks ?? []).map((entry) => entry.id).sort(),
    );
  });

  it("classifies every node's kind and runtime", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    for (const [path, wanted] of Object.entries(oracle.nodes)) {
      const node = snapshot.nodes.find((candidate) => candidate.id === path);
      expect(node, path).toBeDefined();
      expect(node?.kind, `${path} kind`).toBe(wanted.kind);
      expect(node?.runtime, `${path} runtime`).toBe(wanted.runtime);
    }
  });

  it("finds exactly the entry points the oracle describes, with its reasons", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    const found = new Map(
      snapshot.nodes
        .filter((node) => node.entryPoint !== undefined)
        .map((node) => [node.id, node.entryPoint!.reason]),
    );

    // Both directions are asserted. A missing entry point is a file about to be
    // called dead when it is the thing booting the application; an extra one is
    // a file that can never be reported dead however dead it is.
    for (const wanted of oracle.entryPoints ?? []) {
      expect(found.get(wanted.path), wanted.path).toBe(wanted.reason);
    }
    expect([...found.keys()].sort()).toEqual(
      (oracle.entryPoints ?? []).map((entry) => entry.path).sort(),
    );
  });

  it("marks the edges that cross the client/server boundary", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    for (const wanted of oracle.edges) {
      if (wanted.crossesBoundary !== true) continue;
      const found = snapshot.edges.find(
        (edge) => edge.from === wanted.from && edge.to === wanted.to,
      );
      expect(found?.crossesBoundary, `${wanted.from} -> ${wanted.to}`).toBe(true);
    }
  });

  it("finds exactly the cycles the oracle describes", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    const found = snapshot.issues
      .filter((issue) => issue.type === "cycle")
      .map((issue) => [...issue.nodes].sort().join(" ↔ "))
      .sort();
    const wanted = (oracle.issues?.cycle ?? [])
      .map((cycle) => [...cycle].sort().join(" ↔ "))
      .sort();

    expect(found).toEqual(wanted);
  });

  it("finds exactly the dead code the oracle describes", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;
    const issues = oracle.issues;
    if (issues === undefined) return;

    const files = snapshot.issues
      .filter((issue) => issue.type === "unused-file")
      .map((issue) => issue.nodes[0]!)
      .sort();
    expect(files).toEqual([...(issues.unusedFiles ?? [])].sort());

    // Warnings only. Unused *type* exports are reported at `info` and are
    // deliberately absent from every oracle — see the note on
    // `reportUnusedExports` and PLAN §6.
    const exports_ = snapshot.issues
      .filter((issue) => issue.type === "unused-export" && issue.severity === "warning")
      .map((issue) => `${issue.nodes[0]}#${issue.symbols[0]}`)
      .sort();
    expect(exports_).toEqual(
      (issues.unusedExports ?? []).map((entry) => `${entry.path}#${entry.symbol}`).sort(),
    );

    const dependencies = snapshot.issues
      .filter((issue) => issue.type === "unused-dependency")
      .map((issue) => issue.symbols[0]!)
      .sort();
    expect(dependencies).toEqual([...(issues.unusedDependencies ?? [])].sort());
  });

  it("gives every finding a reason a human can act on", async () => {
    const snapshot = await run;

    // `Issue.reason` is required by the schema for exactly this: a dead-code
    // report that cannot explain itself gets ignored after the first false
    // positive, and then the whole feature is dead weight.
    for (const issue of snapshot.issues) {
      expect(issue.reason.length, issue.id).toBeGreaterThan(20);
      expect(issue.detectedBy.length, issue.id).toBeGreaterThan(0);
    }
  });

  it("extracts props exactly as the oracle describes them", async () => {
    const snapshot = await run;
    const oracle = await oracleFor;

    for (const [path, wanted] of Object.entries(oracle.props ?? {})) {
      const node = snapshot.nodes.find((candidate) => candidate.id === path);
      const symbol = node?.symbols?.find((entry) => entry.name === wanted.symbol);
      expect(symbol, `${path}#${wanted.symbol}`).toBeDefined();

      expect(symbol?.propsResolution, `${path}#${wanted.symbol} resolution`).toBe(
        wanted.resolution,
      );
      expect(
        (symbol?.props ?? []).map((prop) => prop.name),
        `${path}#${wanted.symbol} prop names`,
      ).toEqual(wanted.props.map((prop) => prop.name));

      for (const wantedProp of wanted.props) {
        const prop = symbol?.props?.find((entry) => entry.name === wantedProp.name);
        const label = `${path}#${wanted.symbol}.${wantedProp.name}`;
        expect(prop?.optional, `${label} optional`).toBe(wantedProp.optional);
        if (wantedProp.defaultValue !== undefined) {
          expect(prop?.defaultValue, `${label} default`).toBe(wantedProp.defaultValue);
        }
        if (wantedProp.doc !== undefined) {
          expect(prop?.doc, `${label} doc`).toBe(wantedProp.doc);
        }
      }

      if (wanted.doc !== undefined) {
        // The oracle records the summary sentence; the snapshot keeps the whole
        // JSDoc block, because the detail drawer has room for the rest of it.
        expect(symbol?.doc?.split("\n\n")[0], `${path}#${wanted.symbol} doc`).toBe(
          wanted.doc,
        );
      }
    }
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
