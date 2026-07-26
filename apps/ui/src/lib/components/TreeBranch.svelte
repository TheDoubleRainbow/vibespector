<script lang="ts">
  import type { SvelteSet } from "svelte/reactivity";
  import type { Degree } from "../degrees.js";
  import type { TreeEntry } from "../tree.js";
  import { select, view } from "../state/view.svelte.js";
  import Self from "./TreeBranch.svelte";

  interface Props {
    entries: TreeEntry[];
    depth: number;
    expanded: SvelteSet<string>;
    degrees: Map<string, Degree>;
  }

  const { entries, depth, expanded, degrees }: Props = $props();

  /** Indent with padding rather than nested boxes so long paths never wrap. */
  const indent = (level: number): string => `padding-left:${0.5 + level * 0.85}rem`;
</script>

<ul class="text-sm">
  {#each entries as entry (entry.path)}
    <li>
      {#if entry.kind === "folder"}
        <button
          type="button"
          class="flex w-full items-center gap-1.5 py-0.5 pr-2 text-left hover:bg-base-200"
          style={indent(depth)}
          aria-expanded={expanded.has(entry.path)}
          onclick={() =>
            expanded.has(entry.path)
              ? expanded.delete(entry.path)
              : expanded.add(entry.path)}
        >
          <span class="w-3 shrink-0 text-center text-xs text-base-content/40">
            {expanded.has(entry.path) ? "▾" : "▸"}
          </span>
          <span class="truncate font-mono text-base-content/80">{entry.name}</span>
          <span class="ml-auto shrink-0 font-mono text-xs text-base-content/30">
            {entry.fileCount}
          </span>
        </button>

        {#if expanded.has(entry.path)}
          <Self entries={entry.children} depth={depth + 1} {expanded} {degrees} />
        {/if}
      {:else}
        <button
          type="button"
          class="flex w-full items-center gap-1.5 py-0.5 pr-2 text-left hover:bg-base-200"
          class:bg-base-300={view.selected === entry.path}
          style={indent(depth)}
          aria-current={view.selected === entry.path ? "true" : undefined}
          onclick={() => select(entry.path)}
        >
          <span class="w-3 shrink-0"></span>
          <span class="truncate font-mono">{entry.name}</span>

          {#if view.selected === entry.path}
            {@const degree = degrees.get(entry.path)}
            <span class="ml-auto shrink-0 font-mono text-xs text-base-content/50">
              {degree?.imports ?? 0} imports · {degree?.importedBy ?? 0} importers
            </span>
          {:else if entry.node.loc !== undefined}
            <span class="ml-auto shrink-0 font-mono text-xs text-base-content/30">
              {entry.node.loc}
            </span>
          {/if}
        </button>
      {/if}
    </li>
  {/each}
</ul>
