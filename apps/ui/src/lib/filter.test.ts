import { describe, expect, it } from "vitest";
import type { GraphNode, Snapshot } from "@vibespector/schema";
import { createNodeId, extOf, folderOf, nameOf, parseSnapshot } from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { clusterNodeIds, deriveChips, filterNodes, isWithin } from "./filter.js";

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

const NODES = [
  node("next.config.mjs"),
  node("src/app/page.tsx"),
  node("src/components/Button.tsx"),
  node("src/components/Card.tsx"),
  node("src/lib/format.ts"),
];

const ids = (nodes: GraphNode[]): string[] => nodes.map((entry) => entry.id);

describe("filterNodes", () => {
  it("returns everything when nothing is filtered", () => {
    expect(filterNodes(NODES, { query: "", folders: [] })).toHaveLength(NODES.length);
  });

  it("matches on the whole path, not just the filename", () => {
    // In a repo with six `index.ts` files, the path is the only part of the
    // name that distinguishes them.
    expect(ids(filterNodes(NODES, { query: "components/but", folders: [] }))).toEqual([
      "src/components/Button.tsx",
    ]);
  });

  it("ignores case and surrounding whitespace", () => {
    expect(ids(filterNodes(NODES, { query: "  CARD ", folders: [] }))).toEqual([
      "src/components/Card.tsx",
    ]);
  });

  it("keeps everything nested under a selected folder", () => {
    expect(ids(filterNodes(NODES, { query: "", folders: ["src"] }))).toEqual([
      "src/app/page.tsx",
      "src/components/Button.tsx",
      "src/components/Card.tsx",
      "src/lib/format.ts",
    ]);
  });

  it("treats several folders as a union", () => {
    expect(
      ids(filterNodes(NODES, { query: "", folders: ["src/lib", "src/app"] })),
    ).toEqual(["src/app/page.tsx", "src/lib/format.ts"]);
  });

  it("intersects the query with the folder filter", () => {
    expect(
      ids(filterNodes(NODES, { query: "card", folders: ["src/components"] })),
    ).toEqual(["src/components/Card.tsx"]);
  });

  it("can return nothing", () => {
    expect(filterNodes(NODES, { query: "nope", folders: [] })).toEqual([]);
  });
});

describe("isWithin", () => {
  it("matches the folder itself and its descendants", () => {
    expect(isWithin("src/components", "src")).toBe(true);
    expect(isWithin("src", "src")).toBe(true);
  });

  it("does not match a sibling that shares a prefix", () => {
    expect(isWithin("src-legacy/components", "src")).toBe(false);
  });

  it("treats the empty ancestor as everything", () => {
    expect(isWithin("", "")).toBe(true);
    expect(isWithin("src/deep", "")).toBe(true);
  });
});

function snapshotWith(groups: Snapshot["groups"]): Snapshot {
  return parseSnapshot(minimalSnapshotInput({ groups }));
}

describe("deriveChips", () => {
  it("ranks folders by how much code they hold", () => {
    const chips = deriveChips(
      snapshotWith([
        { id: "folder:src", label: "src", kind: "folder", nodes: ["src/a.ts"] },
        {
          id: "folder:src/components",
          label: "src/components",
          kind: "folder",
          nodes: ["src/components/a.tsx", "src/components/b.tsx", "src/components/c.tsx"],
        },
      ]),
    );

    expect(chips.map((chip) => chip.label)).toEqual(["src/components", "src"]);
  });

  it("puts workspace packages first and labels them by package name", () => {
    const chips = deriveChips(
      snapshotWith([
        {
          id: "folder:packages/ui/src",
          label: "packages/ui/src",
          kind: "folder",
          nodes: ["packages/ui/src/a.ts", "packages/ui/src/b.ts"],
        },
        {
          id: "workspace:@fixture/ui",
          label: "@fixture/ui",
          kind: "workspace",
          nodes: ["packages/ui/src/a.ts", "packages/ui/src/b.ts"],
        },
      ]),
    );

    expect(chips[0]).toMatchObject({
      label: "@fixture/ui",
      kind: "workspace",
      // Workspace groups are named by package, but filtering happens on paths.
      path: "packages/ui/src",
    });
  });

  it("drops the root pseudo-folder, which filters nothing", () => {
    const chips = deriveChips(
      snapshotWith([
        { id: "folder:", label: "(root)", kind: "folder", nodes: ["a.ts"] },
        { id: "folder:src", label: "src", kind: "folder", nodes: ["src/a.ts"] },
      ]),
    );

    expect(chips.map((chip) => chip.label)).toEqual(["src"]);
  });

  it("caps the list so the chip row stays one line of information", () => {
    const groups = Array.from({ length: 30 }, (_, index) => ({
      id: `folder:d${index}`,
      label: `d${index}`,
      kind: "folder" as const,
      nodes: [`d${index}/a.ts`],
    }));

    expect(deriveChips(snapshotWith(groups), 6)).toHaveLength(6);
  });
});

describe("clusterNodeIds", () => {
  it("returns the members of the focused cluster", () => {
    const ids = clusterNodeIds(
      snapshotWith([
        {
          id: "cluster:cluster:0",
          label: "src/lib + src/app",
          kind: "cluster",
          nodes: ["src/lib/a.ts", "src/app/page.tsx"],
        },
      ]),
      "cluster:cluster:0",
    );

    expect([...(ids ?? [])].sort()).toEqual(["src/app/page.tsx", "src/lib/a.ts"]);
  });

  it("means no filter when nothing is focused", () => {
    expect(clusterNodeIds(snapshotWith([]), null)).toBeUndefined();
  });

  it("widens back to everything for a cluster the snapshot does not have", () => {
    // A `?cl=` left over in a shared URL, opened against a scan that ran
    // without `--deep`. An empty set here would blank the whole view.
    expect(clusterNodeIds(snapshotWith([]), "cluster:cluster:7")).toBeUndefined();
  });

  it("does not match a folder group that shares the id shape", () => {
    expect(
      clusterNodeIds(
        snapshotWith([
          { id: "folder:src", label: "src", kind: "folder", nodes: ["src/a.ts"] },
        ]),
        "folder:src",
      ),
    ).toBeUndefined();
  });
});

describe("filterNodes with an id set", () => {
  it("keeps only the listed nodes, whatever folder they live in", () => {
    // The whole point of a cluster: `src/lib` and `src/app` in one filter,
    // which no folder chip can express.
    const ids = new Set(["src/app/page.tsx", "src/lib/format.ts"]);
    expect(
      filterNodes(NODES, { query: "", folders: [], ids }).map((node) => node.id),
    ).toEqual(["src/app/page.tsx", "src/lib/format.ts"]);
  });

  it("intersects with the search box rather than replacing it", () => {
    const ids = new Set(["src/app/page.tsx", "src/lib/format.ts"]);
    expect(
      filterNodes(NODES, { query: "format", folders: [], ids }).map((node) => node.id),
    ).toEqual(["src/lib/format.ts"]);
  });

  it("treats an absent id set as everything", () => {
    expect(filterNodes(NODES, { query: "", folders: [], ids: undefined })).toHaveLength(
      NODES.length,
    );
  });
});
