<script lang="ts">
  import type { Snapshot } from "@vibespector/schema";
  import { deriveChips } from "../filter.js";
  import { clearFolders, toggleFolder, view } from "../state/view.svelte.js";

  interface Props {
    snapshot: Snapshot;
  }

  const { snapshot }: Props = $props();

  const chips = $derived(deriveChips(snapshot));
</script>

{#if chips.length > 0}
  <div class="flex flex-wrap items-center gap-1.5">
    {#each chips as chip (chip.path + chip.label)}
      <button
        type="button"
        class="badge badge-sm gap-1 font-mono"
        class:badge-primary={view.folders.includes(chip.path)}
        class:badge-outline={!view.folders.includes(chip.path)}
        class:badge-secondary={chip.kind === "workspace" && !view.folders.includes(chip.path)}
        aria-pressed={view.folders.includes(chip.path)}
        onclick={() => toggleFolder(chip.path)}
      >
        {chip.label}
        <span class="opacity-60">{chip.count}</span>
      </button>
    {/each}

    {#if view.folders.length > 0}
      <button type="button" class="btn btn-ghost btn-xs" onclick={clearFolders}>
        clear
      </button>
    {/if}
  </div>
{/if}
