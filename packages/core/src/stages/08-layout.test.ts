import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { analyze } from "../index.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const fixture = (name: string): string => resolve(repoRoot, "fixtures", name);

describe("08-layout", () => {
  it("produces byte-identical coordinates across runs", async () => {
    // The promise the whole design rests on: open the tool twice, see the same
    // picture. Anything non-deterministic in ELK's tie-breaking, or in the order
    // we hand it nodes, shows up here rather than as a user wondering why their
    // codebase rearranged itself overnight.
    const [first, second] = await Promise.all([
      analyze({ cwd: fixture("next-app-router") }),
      analyze({ cwd: fixture("next-app-router") }),
    ]);

    expect(JSON.stringify(second.layout)).toBe(JSON.stringify(first.layout));
  });

  it("lays out the largest fixture well inside the frame budget", async () => {
    const snapshot = await analyze({ cwd: fixture("next-app-router") });
    const stage = snapshot.stages.find((entry) => entry.stage === "08-layout");

    expect(stage?.ok).toBe(true);
    expect(stage?.durationMs).toBeLessThan(2000);
  });

  it("never overlaps two nodes", async () => {
    const snapshot = await analyze({ cwd: fixture("next-app-router") });
    const boxes = Object.entries(snapshot.layout?.nodes ?? {});

    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const [aId, a] = boxes[i]!;
        const [bId, b] = boxes[j]!;
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart, `${aId} overlaps ${bId}`).toBe(true);
      }
    }
  });

  it("sizes a node by its structural importance", async () => {
    const snapshot = await analyze({ cwd: fixture("next-app-router") });
    const nodes = snapshot.layout?.nodes ?? {};

    const ranked = [...snapshot.nodes]
      .filter((node) => node.metrics?.pagerank !== undefined)
      .sort((a, b) => (b.metrics!.pagerank ?? 0) - (a.metrics!.pagerank ?? 0));

    const most = ranked[0];
    const least = ranked[ranked.length - 1];
    if (most === undefined || least === undefined) throw new Error("no metrics");
    expect(most.metrics!.pagerank).toBeGreaterThan(least.metrics!.pagerank!);

    expect(nodes[most.id]!.height).toBeGreaterThan(nodes[least.id]!.height);
  });

  it("draws a type-only module at minimum height however many files import it", async () => {
    // `src/types/user.ts` has two importers and no runtime presence at all —
    // every edge into it is erased at build time. Sizing it by raw importer
    // count would draw a module that ships nothing as one of the busiest things
    // in the project.
    const snapshot = await analyze({ cwd: fixture("next-app-router") });
    const nodes = snapshot.layout?.nodes ?? {};

    const types = nodes["src/types/user.ts"];
    const orphan = nodes["src/components/Orphan.tsx"];
    expect(types).toBeDefined();
    expect(orphan).toBeDefined();
    expect(types!.height).toBe(orphan!.height);

    // Still two importers, so the fact is recorded — just not as size.
    const node = snapshot.nodes.find((entry) => entry.id === "src/types/user.ts");
    expect(node?.metrics?.inDegree).toBe(2);
  });

  it("draws only the best-connected nodes when over the budget", async () => {
    const snapshot = await analyze({ cwd: fixture("next-app-router"), maxNodes: 4 });
    const positioned = Object.keys(snapshot.layout?.nodes ?? {});

    // Analysis is untouched — the cap is on the drawing, so the tree, the search
    // box and every later report still see the whole project.
    expect(snapshot.nodes.length).toBeGreaterThan(4);
    expect(positioned).toHaveLength(4);

    const degree = new Map<string, number>();
    for (const edge of snapshot.edges) {
      degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
      degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
    }
    const cheapest = Math.min(...positioned.map((id) => degree.get(id) ?? 0));
    const dropped = snapshot.nodes
      .filter((node) => !positioned.includes(node.id))
      .map((node) => degree.get(node.id) ?? 0);

    expect(Math.max(...dropped)).toBeLessThanOrEqual(cheapest);
  });

  it("reports the cap in its stage note rather than applying it silently", async () => {
    const snapshot = await analyze({ cwd: fixture("next-app-router"), maxNodes: 4 });
    const stage = snapshot.stages.find((entry) => entry.stage === "08-layout");

    expect(stage?.note).toContain("4 of");
    expect(stage?.note).toContain("budget");
  });
});
