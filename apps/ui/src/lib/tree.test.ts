import { describe, expect, it } from "vitest";
import type { GraphNode } from "@vibespector/schema";
import { createNodeId, extOf, folderOf, nameOf } from "@vibespector/schema";
import { buildTree, type TreeEntry, type TreeFolder } from "./tree.js";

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

/** Flattens to `depth:name` lines so a whole tree fits in one assertion. */
function outline(folder: TreeFolder, depth = 0, into: string[] = []): string[] {
  for (const child of folder.children) {
    into.push(`${"  ".repeat(depth)}${child.name}`);
    if (child.kind === "folder") outline(child, depth + 1, into);
  }
  return into;
}

describe("buildTree", () => {
  it("nests files under their folders", () => {
    const tree = buildTree([
      node("src/app/page.tsx"),
      node("src/app/layout.tsx"),
      node("src/lib/format.ts"),
    ]);

    expect(outline(tree)).toEqual([
      "src",
      "  app",
      "    layout.tsx",
      "    page.tsx",
      "  lib",
      "    format.ts",
    ]);
  });

  it("puts folders before files and sorts each alphabetically", () => {
    const tree = buildTree([
      node("z.ts"),
      node("a.ts"),
      node("beta/one.ts"),
      node("alpha/one.ts"),
    ]);

    expect(outline(tree)).toEqual([
      "alpha",
      "  one.ts",
      "beta",
      "  one.ts",
      "a.ts",
      "z.ts",
    ]);
  });

  it("collapses a chain of single-child folders into one row", () => {
    // Four rows of staircase to reach one file is four clicks that reveal
    // nothing the collapsed row does not already say.
    const tree = buildTree([node("src/app/api/health/route.ts")]);

    expect(outline(tree)).toEqual(["src/app/api/health", "  route.ts"]);
  });

  it("keeps the chain open when a level has a sibling", () => {
    const tree = buildTree([
      node("src/app/api/health/route.ts"),
      node("src/app/page.tsx"),
    ]);

    expect(outline(tree)).toEqual([
      "src/app",
      "  api/health",
      "    route.ts",
      "  page.tsx",
    ]);
  });

  it("can be told not to collapse", () => {
    const tree = buildTree([node("src/app/api/health/route.ts")], {
      collapseChains: false,
    });

    expect(outline(tree)).toEqual(["src", "  app", "    api", "      health", "        route.ts"]);
  });

  it("keeps root-level files at the root", () => {
    const tree = buildTree([node("next.config.mjs"), node("src/app/page.tsx")]);
    expect(outline(tree)).toEqual(["src/app", "  page.tsx", "next.config.mjs"]);
  });

  it("counts files at every level", () => {
    const tree = buildTree([
      node("src/a.ts"),
      node("src/deep/b.ts"),
      node("src/deep/c.ts"),
    ]);

    const src = tree.children[0] as TreeFolder;
    expect(src.fileCount).toBe(3);
    expect((src.children.find(isFolder) as TreeFolder).fileCount).toBe(2);
  });

  it("handles an empty project", () => {
    expect(buildTree([]).children).toEqual([]);
  });
});

function isFolder(entry: TreeEntry): entry is TreeFolder {
  return entry.kind === "folder";
}
