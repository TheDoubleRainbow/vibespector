import { describe, expect, it } from "vitest";
import type { EdgeKind, GraphEdge, GraphNode, Snapshot } from "@vibespector/schema";
import {
  createEdgeId,
  createNodeId,
  extOf,
  folderOf,
  nameOf,
  parseSnapshot,
} from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { deriveBlastRadius, diffTotals } from "./blast.js";

function node(path: string): GraphNode {
  return {
    id: createNodeId(path),
    path,
    name: nameOf(path),
    folder: folderOf(path),
    ext: extOf(path),
    kind: "unknown",
    runtime: "unknown",
    thirdParty: [],
    builtin: [],
  };
}

function edge(from: string, to: string, kind: EdgeKind = "import"): GraphEdge {
  return { id: createEdgeId(from, to, kind), from, to, kind };
}

/**
 * The `next-app-router` fixture's shape.
 *
 * Reused rather than invented so the assertions below are about a graph that
 * actually exists, with the dynamic import, the RPC edge and the type-only
 * edges all in the places the oracle puts them.
 */
const NODES = [
  "src/app/page.tsx",
  "src/app/dashboard/page.tsx",
  "src/app/actions.ts",
  "src/components/Button.tsx",
  "src/components/Card.tsx",
  "src/components/IconButton.tsx",
  "src/components/HeavyChart.tsx",
  "src/hooks/useCounter.ts",
  "src/lib/format.ts",
  "src/types/user.ts",
];

const EDGES = [
  edge("src/app/page.tsx", "src/components/Card.tsx"),
  edge("src/app/page.tsx", "src/types/user.ts", "type-only"),
  edge("src/app/dashboard/page.tsx", "src/components/Button.tsx"),
  edge("src/app/dashboard/page.tsx", "src/components/IconButton.tsx"),
  edge("src/app/dashboard/page.tsx", "src/lib/format.ts"),
  edge("src/app/dashboard/page.tsx", "src/components/HeavyChart.tsx", "dynamic-import"),
  edge("src/components/Button.tsx", "src/app/actions.ts", "server-action"),
  edge("src/components/Button.tsx", "src/hooks/useCounter.ts"),
  edge("src/components/IconButton.tsx", "src/components/Button.tsx"),
  edge("src/app/actions.ts", "src/types/user.ts", "type-only"),
];

function snapshotWith(
  changed: Array<{ path: string; status?: "modified" | "added" | "untracked" }>,
  available = true,
): Snapshot {
  return parseSnapshot(
    minimalSnapshotInput({
      nodes: NODES.map(node),
      edges: EDGES,
      git: {
        available,
        mode: available ? "working-tree" : "none",
        changed: changed.map((file) => ({
          path: file.path,
          status: file.status ?? "modified",
          added: 3,
          removed: 1,
        })),
        coChange: [],
        sampledCommits: 10,
      },
    }),
  );
}

describe("deriveBlastRadius", () => {
  it("reports nothing when git did not run", () => {
    expect(deriveBlastRadius(snapshotWith([], false)).available).toBe(false);
    expect(deriveBlastRadius(null).available).toBe(false);
  });

  it("is available but empty for a clean working tree", () => {
    // Distinct from "git did not run" — one is a clean tree, the other is no
    // answer at all, and the UI says different things about them.
    const radius = deriveBlastRadius(snapshotWith([]));
    expect(radius.available).toBe(true);
    expect(radius.changed).toEqual([]);
  });

  it("walks importers transitively, not imports", () => {
    // The direction that matters. Editing `useCounter` breaks its importers;
    // the modules it imports could not care less.
    const radius = deriveBlastRadius(snapshotWith([{ path: "src/hooks/useCounter.ts" }]));

    expect(radius.changed).toEqual(["src/hooks/useCounter.ts"]);
    expect(radius.downstream).toEqual([
      "src/app/dashboard/page.tsx",
      "src/components/Button.tsx",
      "src/components/IconButton.tsx",
    ]);
  });

  it("counts a dynamic import as downstream", () => {
    // Lazy is still a real dependency: change `HeavyChart` and the page that
    // `await import()`s it ships different bytes.
    const radius = deriveBlastRadius(
      snapshotWith([{ path: "src/components/HeavyChart.tsx" }]),
    );
    expect(radius.downstream).toEqual(["src/app/dashboard/page.tsx"]);
  });

  it("does not carry a change through a type-only edge", () => {
    // The single most important assertion here. `src/types/user.ts` is imported
    // by two modules with `import type`; changing an interface's *shape* is a
    // recompile, not a rebuild, and reporting it as a downstream bundle change
    // would overstate the radius of every type edit in the project.
    const radius = deriveBlastRadius(snapshotWith([{ path: "src/types/user.ts" }]));

    expect(radius.downstream).toEqual([]);
    expect(radius.typeOnly).toEqual(["src/app/actions.ts", "src/app/page.tsx"]);
  });

  it("treats a server action's caller as an RPC contract, not a rebuild", () => {
    // PLAN §7 risk #1. `Button.tsx` never contained the action's code, so
    // changing the action does not change Button's bundle — but the contract
    // between them just moved, which is exactly what is worth flagging.
    const radius = deriveBlastRadius(snapshotWith([{ path: "src/app/actions.ts" }]));

    expect(radius.rpc).toEqual(["src/components/Button.tsx"]);
    expect(radius.downstream).toEqual([]);
    // And it does not then flow onwards to Button's own importers.
    expect(radius.relations.get("src/components/IconButton.tsx")).toBeUndefined();
  });

  it("prefers the tier that actually costs a rebuild", () => {
    // `Button` imports the changed action over RPC *and* is downstream of the
    // changed hook. Reporting it as `rpc` would understate what it costs.
    const radius = deriveBlastRadius(
      snapshotWith([{ path: "src/app/actions.ts" }, { path: "src/hooks/useCounter.ts" }]),
    );

    expect(radius.relations.get("src/components/Button.tsx")).toBe("downstream");
    expect(radius.rpc).toEqual([]);
  });

  it("keeps `changed` above every derived tier", () => {
    const radius = deriveBlastRadius(
      snapshotWith([
        { path: "src/components/Button.tsx" },
        { path: "src/hooks/useCounter.ts" },
      ]),
    );

    expect(radius.relations.get("src/components/Button.tsx")).toBe("changed");
    expect(radius.downstream).not.toContain("src/components/Button.tsx");
  });

  it("separates changed files the graph has no node for", () => {
    // A README, a lockfile, a new file that is not a module. Real changes, and
    // not things the graph can say anything downstream about.
    const radius = deriveBlastRadius(
      snapshotWith([
        { path: "README.md" },
        { path: "pnpm-lock.yaml" },
        { path: "src/lib/format.ts" },
      ]),
    );

    expect(radius.untracked).toEqual(["README.md", "pnpm-lock.yaml"]);
    expect(radius.changed).toEqual(["src/lib/format.ts"]);
  });

  it("terminates on a cycle", () => {
    const cyclic = parseSnapshot(
      minimalSnapshotInput({
        nodes: [node("a.ts"), node("b.ts")],
        edges: [edge("a.ts", "b.ts"), edge("b.ts", "a.ts")],
        git: {
          available: true,
          mode: "working-tree",
          changed: [{ path: "a.ts", status: "modified", added: 1, removed: 0 }],
          coChange: [],
          sampledCommits: 1,
        },
      }),
    );

    expect(deriveBlastRadius(cyclic).downstream).toEqual(["b.ts"]);
  });
});

describe("diffTotals", () => {
  it("sums the diff", () => {
    expect(
      diffTotals([
        { path: "a.ts", status: "modified", added: 10, removed: 4 },
        { path: "b.ts", status: "added", added: 30, removed: 0 },
      ]),
    ).toEqual({ added: 40, removed: 4 });
  });

  it("is zero for an empty diff", () => {
    expect(diffTotals([])).toEqual({ added: 0, removed: 0 });
  });
});
