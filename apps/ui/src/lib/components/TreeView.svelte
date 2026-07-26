<script lang="ts">
  import { SvelteSet } from "svelte/reactivity";
  import type { GraphNode } from "@vibespector/schema";
  import type { Degree } from "../degrees.js";
  import { buildTree, type TreeFolder } from "../tree.js";
  import { view } from "../state/view.svelte.js";
  import EmptyState from "./EmptyState.svelte";
  import TreeBranch from "./TreeBranch.svelte";

  interface Props {
    nodes: GraphNode[];
    degrees: Map<string, Degree>;
  }

  const { nodes, degrees }: Props = $props();

  /**
   * Past this many files, opening everything produces a scrollbar with no
   * information in it. Below it, an all-open tree is the fastest way to get the
   * shape of a project into your head.
   */
  const AUTO_EXPAND_LIMIT = 400;

  const tree = $derived(buildTree(nodes));
  const expanded = new SvelteSet<string>();

  /**
   * Recomputes which folders start open whenever the visible set changes.
   *
   * Filtering has to force everything open: a match three folders deep inside a
   * collapsed branch is indistinguishable from no match at all, which makes the
   * search box look broken.
   */
  $effect(() => {
    const filtering = view.query.trim() !== "" || view.folders.length > 0;
    const next =
      filtering || nodes.length <= AUTO_EXPAND_LIMIT
        ? allFolders(tree)
        : foldersToDepth(tree, 2);

    expanded.clear();
    for (const path of next) expanded.add(path);
  });

  function allFolders(folder: TreeFolder, into: string[] = []): string[] {
    for (const child of folder.children) {
      if (child.kind !== "folder") continue;
      into.push(child.path);
      allFolders(child, into);
    }
    return into;
  }

  function foldersToDepth(folder: TreeFolder, depth: number, into: string[] = []): string[] {
    if (depth <= 0) return into;
    for (const child of folder.children) {
      if (child.kind !== "folder") continue;
      into.push(child.path);
      foldersToDepth(child, depth - 1, into);
    }
    return into;
  }
</script>

{#if nodes.length === 0}
  <EmptyState
    title="Nothing matches those filters"
    body="Clear the search box or a folder chip to widen the view."
  />
{:else}
  <div class="h-full overflow-auto py-1">
    <TreeBranch entries={tree.children} depth={0} {expanded} {degrees} />
  </div>
{/if}
