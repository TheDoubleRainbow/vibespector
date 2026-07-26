import { describe, expect, it } from "vitest";
import { createEdgeId, type EdgeKind, type GraphEdge } from "@vibespector/schema";
import {
  findCycles,
  forwardIndex,
  reachableFrom,
  reverseIndex,
} from "./reachability.js";

function edge(from: string, to: string, kind: EdgeKind = "import"): GraphEdge {
  return { id: createEdgeId(from, to, kind), from, to, kind };
}

describe("forwardIndex", () => {
  it("drops edges that are erased at build time", () => {
    const index = forwardIndex([
      edge("a.ts", "b.ts"),
      edge("a.ts", "types.ts", "type-only"),
      edge("a.ts", "actions.ts", "server-action"),
    ]);

    expect(index.get("a.ts")).toEqual(["b.ts"]);
  });

  it("collapses two edges between the same pair", () => {
    // A value import plus a dynamic import of the same module is two edges in
    // the snapshot and one relationship to a traversal.
    const index = forwardIndex([
      edge("a.ts", "b.ts"),
      edge("a.ts", "b.ts", "dynamic-import"),
    ]);

    expect(index.get("a.ts")).toEqual(["b.ts"]);
  });
});

describe("reverseIndex", () => {
  it("answers who would break if this changed", () => {
    const index = reverseIndex([edge("a.ts", "c.ts"), edge("b.ts", "c.ts")]);
    expect(index.get("c.ts")?.sort()).toEqual(["a.ts", "b.ts"]);
  });
});

describe("reachableFrom", () => {
  const graph = forwardIndex([
    edge("main.ts", "app.ts"),
    edge("app.ts", "widget.ts"),
    edge("widget.ts", "util.ts"),
    edge("orphan.ts", "util.ts"),
  ]);

  it("includes the roots", () => {
    expect([...reachableFrom(["main.ts"], graph)].sort()).toEqual([
      "app.ts",
      "main.ts",
      "util.ts",
      "widget.ts",
    ]);
  });

  it("returns nothing for no roots", () => {
    expect(reachableFrom([], graph).size).toBe(0);
  });

  it("terminates on a cycle", () => {
    const cyclic = forwardIndex([edge("a.ts", "b.ts"), edge("b.ts", "a.ts")]);
    expect([...reachableFrom(["a.ts"], cyclic)].sort()).toEqual(["a.ts", "b.ts"]);
  });

  it("neither enters nor traverses a boundary", () => {
    // The Next case: a server page renders a `'use client'` component. That
    // component is not server code, and neither is anything below it.
    const app = forwardIndex([
      edge("page.tsx", "Card.tsx"),
      edge("page.tsx", "Button.tsx"),
      edge("Button.tsx", "useCounter.ts"),
    ]);

    const server = reachableFrom(["page.tsx"], app, {
      boundaries: new Set(["Button.tsx", "useCounter.ts"]),
    });

    expect([...server].sort()).toEqual(["Card.tsx", "page.tsx"]);
  });

  it("still propagates out of a root that is itself a boundary", () => {
    // Every `'use client'` module is a boundary *and* a client root. Skipping
    // roots along with the rest would leave the client graph as nothing but its
    // own entry points.
    const app = forwardIndex([edge("Button.tsx", "helper.ts")]);

    const client = reachableFrom(["Button.tsx"], app, {
      boundaries: new Set(["Button.tsx"]),
    });

    expect([...client].sort()).toEqual(["Button.tsx", "helper.ts"]);
  });
});

describe("findCycles", () => {
  it("finds a two-module cycle", () => {
    const edges = [edge("a.ts", "b.ts"), edge("b.ts", "a.ts")];
    expect(findCycles(["a.ts", "b.ts"], forwardIndex(edges))).toEqual([
      ["a.ts", "b.ts"],
    ]);
  });

  it("does not manufacture a cycle out of an erased edge", () => {
    // This is the `messy-monorepo` case. `audit.ts` points back at `user.ts`
    // with `import type`, which disappears at build time. Once a cycle report
    // contains fiction nobody reads the real entries.
    const edges = [edge("user.ts", "audit.ts"), edge("audit.ts", "user.ts", "type-only")];
    expect(findCycles(["user.ts", "audit.ts"], forwardIndex(edges))).toEqual([]);
  });

  it("ignores an acyclic graph, however tangled", () => {
    const edges = [
      edge("a.ts", "b.ts"),
      edge("a.ts", "c.ts"),
      edge("b.ts", "d.ts"),
      edge("c.ts", "d.ts"),
    ];
    expect(findCycles(["a.ts", "b.ts", "c.ts", "d.ts"], forwardIndex(edges))).toEqual([]);
  });

  it("reports a self-import", () => {
    const edges = [edge("a.ts", "a.ts")];
    expect(findCycles(["a.ts"], forwardIndex(edges))).toEqual([["a.ts"]]);
  });

  it("separates two independent cycles", () => {
    const edges = [
      edge("a.ts", "b.ts"),
      edge("b.ts", "a.ts"),
      edge("x.ts", "y.ts"),
      edge("y.ts", "x.ts"),
    ];
    expect(findCycles(["a.ts", "b.ts", "x.ts", "y.ts"], forwardIndex(edges))).toEqual([
      ["a.ts", "b.ts"],
      ["x.ts", "y.ts"],
    ]);
  });

  it("orders members so a cycle keeps its identity across runs", () => {
    // `Issue.id` is built from the member list, and a dismissal keyed on an id
    // that reshuffles between scans is a dismissal that stops working.
    const edges = [edge("c.ts", "a.ts"), edge("a.ts", "b.ts"), edge("b.ts", "c.ts")];
    const forwards = findCycles(["a.ts", "b.ts", "c.ts"], forwardIndex(edges));
    const backwards = findCycles(["c.ts", "b.ts", "a.ts"], forwardIndex(edges));

    expect(forwards).toEqual([["a.ts", "b.ts", "c.ts"]]);
    expect(backwards).toEqual(forwards);
  });

  it("survives a chain deep enough to blow a recursive implementation", () => {
    const ids = Array.from({ length: 20_000 }, (_, index) => `m${index}.ts`);
    const edges = ids.slice(0, -1).map((id, index) => edge(id, ids[index + 1]!));
    edges.push(edge(ids[ids.length - 1]!, ids[0]!));

    expect(findCycles(ids, forwardIndex(edges))).toHaveLength(1);
  });
});
