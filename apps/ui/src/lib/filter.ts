import type { GraphNode, Snapshot } from "@vibespector/schema";

export interface NodeFilters {
  /** Free text, matched against the path. Empty means "everything". */
  query: string;
  /** Folder paths to keep. Empty means "everything", not "nothing". */
  folders: readonly string[];
}

/**
 * Narrows the node list to what the current filters admit.
 *
 * Pure, and separate from any component, so filter behaviour can be pinned down
 * by tests instead of by clicking around. This is the same boundary M3 draws
 * for the graph's `derive.ts`, drawn early so both halves share it.
 */
export function filterNodes(
  nodes: readonly GraphNode[],
  filters: NodeFilters,
): GraphNode[] {
  const query = filters.query.trim().toLowerCase();
  const folders = filters.folders;

  return nodes.filter((node) => {
    if (folders.length > 0 && !folders.some((folder) => isWithin(node.folder, folder))) {
      return false;
    }
    return query === "" || matches(node, query);
  });
}

/**
 * Substring match on the full path, not just the filename.
 *
 * Typing `components/but` should find `src/components/Button.tsx`, and in a
 * repo with six `index.ts` files the path is the only part of the name that
 * distinguishes them.
 */
function matches(node: GraphNode, query: string): boolean {
  return node.id.toLowerCase().includes(query);
}

/** A folder filter keeps the folder itself and everything nested under it. */
export function isWithin(folder: string, ancestor: string): boolean {
  if (ancestor === "") return true;
  return folder === ancestor || folder.startsWith(`${ancestor}/`);
}

export interface FolderChip {
  path: string;
  label: string;
  count: number;
  kind: "folder" | "workspace";
}

/**
 * The quick filters shown under the search bar.
 *
 * Ranked by file count rather than taken from the top of the tree, because the
 * top of the tree in a typical React project is a single `src` chip that
 * filters nothing. The folders worth one click are the ones that actually hold
 * the code.
 *
 * Workspace packages always come first and are never truncated away: in a
 * monorepo the package boundary is the one division a reader already has in
 * their head.
 */
export function deriveChips(snapshot: Snapshot, limit = 10): FolderChip[] {
  const workspaces = snapshot.groups
    .filter((group) => group.kind === "workspace")
    .map((group) => ({
      // Workspace groups are labelled by package name, but filtering happens on
      // paths, so the chip carries the directory its nodes share.
      path: commonFolder(group.nodes),
      label: group.label,
      count: group.nodes.length,
      kind: "workspace" as const,
    }))
    .filter((chip) => chip.count > 0)
    .sort((a, b) => a.label.localeCompare(b.label));

  const folders = snapshot.groups
    .filter((group) => group.kind === "folder" && group.nodes.length > 0)
    .map((group) => ({
      path: group.label === "(root)" ? "" : group.label,
      label: group.label,
      count: group.nodes.length,
      kind: "folder" as const,
    }))
    .filter((chip) => chip.path !== "")
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, Math.max(0, limit - workspaces.length));

  return [...workspaces, ...folders];
}

function commonFolder(paths: readonly string[]): string {
  const first = paths[0];
  if (first === undefined) return "";

  let prefix = first.split("/").slice(0, -1);
  for (const path of paths.slice(1)) {
    const parts = path.split("/").slice(0, -1);
    let shared = 0;
    while (shared < prefix.length && shared < parts.length && prefix[shared] === parts[shared]) {
      shared += 1;
    }
    prefix = prefix.slice(0, shared);
  }
  return prefix.join("/");
}
