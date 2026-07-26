<script lang="ts">
  import type { Snapshot } from "@vibespector/schema";
  import { MODES, type Mode } from "../state/url.js";
  import { setMode, view } from "../state/view.svelte.js";

  interface Props {
    snapshot: Snapshot;
  }

  const { snapshot }: Props = $props();

  const LABELS: Record<Mode, string> = {
    overview: "Overview",
    dead: "Dead code",
    diff: "Uncommitted",
  };

  const stats = $derived([
    { label: "files", value: snapshot.stats.fileCount },
    { label: "edges", value: snapshot.stats.edgeCount },
    { label: "lines", value: snapshot.stats.totalLoc },
  ]);
</script>

<header class="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-base-300 px-4 py-3">
  <div class="flex min-w-0 items-baseline gap-2">
    <span class="font-mono text-sm font-semibold tracking-tight">vibespector</span>
    <span class="truncate text-xs text-base-content/50" title={snapshot.root}>
      {snapshot.project.name ?? snapshot.root}
    </span>
  </div>

  <nav class="tabs tabs-box tabs-sm" aria-label="Mode">
    {#each MODES as mode (mode)}
      <button
        type="button"
        class="tab"
        class:tab-active={view.mode === mode}
        aria-current={view.mode === mode ? "page" : undefined}
        onclick={() => setMode(mode)}
      >
        {LABELS[mode]}
      </button>
    {/each}
  </nav>

  <dl class="ml-auto flex items-baseline gap-4 text-xs text-base-content/60">
    {#each stats as stat (stat.label)}
      <div class="flex items-baseline gap-1">
        <dt class="sr-only">{stat.label}</dt>
        <dd class="font-mono text-sm text-base-content">{stat.value.toLocaleString()}</dd>
        <span>{stat.label}</span>
      </div>
    {/each}
  </dl>
</header>
