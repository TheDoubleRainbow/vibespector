import type { GraphNode } from "@vibespector/schema";

export interface TreeFile {
  kind: "file";
  /** Node id, which is also the path. */
  path: string;
  name: string;
  node: GraphNode;
}

export interface TreeFolder {
  kind: "folder";
  /** Posix folder path relative to the project root. `""` for the tree root. */
  path: string;
  /**
   * What to render. Differs from the last segment of `path` when a chain of
   * single-child folders has been collapsed, e.g. `app/api/health`.
   */
  name: string;
  children: TreeEntry[];
  fileCount: number;
}

export type TreeEntry = TreeFolder | TreeFile;

export interface BuildTreeOptions {
  /**
   * Fold `a/` → `b/` → `c/` into one `a/b/c` row when each level has a single
   * child folder and nothing else.
   *
   * On by default because the alternative is four rows of staircase to reach
   * `src/app/api/health/route.ts`, which costs four clicks and tells you
   * nothing you could not read off the one row.
   */
  collapseChains?: boolean;
}

/**
 * Turns a flat node list into a directory tree.
 *
 * Pure and free of any component, so the shape of the tree can be tested
 * without rendering anything — the same reasoning that keeps `derive.ts` pure
 * for the graph in M3.
 */
export function buildTree(
  nodes: readonly GraphNode[],
  options: BuildTreeOptions = {},
): TreeFolder {
  const root: TreeFolder = {
    kind: "folder",
    path: "",
    name: "",
    children: [],
    fileCount: 0,
  };
  const folders = new Map<string, TreeFolder>([["", root]]);

  const folderAt = (path: string): TreeFolder => {
    const existing = folders.get(path);
    if (existing !== undefined) return existing;

    const slash = path.lastIndexOf("/");
    const parent = folderAt(slash === -1 ? "" : path.slice(0, slash));
    const folder: TreeFolder = {
      kind: "folder",
      path,
      name: slash === -1 ? path : path.slice(slash + 1),
      children: [],
      fileCount: 0,
    };
    folders.set(path, folder);
    parent.children.push(folder);
    return folder;
  };

  for (const node of [...nodes].sort((a, b) => a.id.localeCompare(b.id))) {
    folderAt(node.folder).children.push({
      kind: "file",
      path: node.id,
      name: node.name,
      node,
    });
  }

  sort(root);
  count(root);
  return options.collapseChains === false ? root : collapse(root);
}

/** Folders before files, each alphabetical — the order every file browser uses. */
function sort(folder: TreeFolder): void {
  folder.children.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (const child of folder.children) {
    if (child.kind === "folder") sort(child);
  }
}

function count(folder: TreeFolder): number {
  folder.fileCount = folder.children.reduce(
    (total, child) => total + (child.kind === "folder" ? count(child) : 1),
    0,
  );
  return folder.fileCount;
}

function collapse(folder: TreeFolder): TreeFolder {
  const children = folder.children.map((child) =>
    child.kind === "folder" ? collapse(child) : child,
  );

  const only = children[0];
  // The root is never collapsed into its child: doing so would hide the fact
  // that the whole project lives under `src`, which is worth knowing.
  if (folder.path !== "" && children.length === 1 && only?.kind === "folder") {
    return { ...only, name: `${folder.name}/${only.name}` };
  }

  return { ...folder, children };
}
