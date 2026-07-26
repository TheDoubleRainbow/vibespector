import type { EdgeKind } from "./edge.js";
import type { IssueType } from "./issue.js";

/**
 * Node ids are posix-relative paths from the project root.
 *
 * Paths are already unique per project, readable in logs, stable across runs,
 * and directly usable as a UI label — a synthetic id would buy nothing and cost
 * a lookup table everywhere.
 */
export function createNodeId(relativePath: string): string {
  return toPosix(relativePath);
}

/**
 * Edge ids include the kind, because the same pair of files can legitimately be
 * connected twice — a `type-only` import of a type plus a runtime `import` of a
 * value from the same module is common, and collapsing them would lose the
 * distinction that makes `type-only` worth tracking at all.
 */
export function createEdgeId(from: string, to: string, kind: EdgeKind): string {
  return `${from}->${to}:${kind}`;
}

export function createIssueId(type: IssueType, nodes: readonly string[]): string {
  return `${type}:${nodes.join("|")}`;
}

export function createGroupId(kind: string, label: string): string {
  return `${kind}:${label}`;
}

/** Normalises Windows separators. Every path in a snapshot is posix-style. */
export function toPosix(path: string): string {
  return path.replace(/\\/g, "/");
}

/** Posix dirname relative to the root. Returns `""` for root-level files. */
export function folderOf(relativePath: string): string {
  const posix = toPosix(relativePath);
  const index = posix.lastIndexOf("/");
  return index === -1 ? "" : posix.slice(0, index);
}

/** Basename including extension. */
export function nameOf(relativePath: string): string {
  const posix = toPosix(relativePath);
  const index = posix.lastIndexOf("/");
  return index === -1 ? posix : posix.slice(index + 1);
}

/**
 * Extension without the leading dot, lowercased. Returns `""` when there is no
 * extension, and treats dotfiles like `.gitignore` as extensionless rather than
 * reporting `gitignore` as their type.
 */
export function extOf(relativePath: string): string {
  const name = nameOf(relativePath);
  const index = name.lastIndexOf(".");
  if (index <= 0) return "";
  return name.slice(index + 1).toLowerCase();
}
