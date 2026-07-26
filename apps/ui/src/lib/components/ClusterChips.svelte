<script lang="ts">
  import type { Snapshot } from "@vibespector/schema";
  import { folderColor } from "../graph/palette.js";
  import { focusCluster, view } from "../state/view.svelte.js";

  interface Props {
    snapshot: Snapshot;
  }

  const { snapshot }: Props = $props();

  const clusters = $derived(
    snapshot.groups.filter((group) => group.kind === "cluster" && group.nodes.length > 0),
  );

  /**
   * Whether a cluster's members share one directory.
   *
   * The ones that do not are the interesting output — a subsystem the folder
   * tree does not know about — so they are marked rather than left for the
   * reader to notice by comparing paths.
   */
  function spansFolders(nodes: readonly string[]): boolean {
    const folders = new Set(
      nodes.map((id) => (id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : "")),
    );
    return folders.size > 1;
  }
</script>

{#if clusters.length > 0}
  <div class="flex flex-col gap-1">
    <p class="text-xs text-base-content/40">
      Architectural clusters
      <span class="text-base-content/30">— how the code actually groups itself</span>
    </p>
    <div class="flex flex-wrap items-center gap-1.5">
      {#each clusters as cluster (cluster.id)}
        <!--
          `max-w` plus `truncate` rather than letting the label wrap. A cluster
          spanning two deep directories has a label longer than the chip row,
          and daisyUI badges do not reflow — the text simply draws over its own
          border. The full label is on the title, where it is still readable.
        -->
        <button
          type="button"
          class="badge badge-sm h-auto max-w-full gap-1 font-mono"
          class:badge-outline={view.cluster !== cluster.id}
          style={view.cluster === cluster.id
            ? `background-color:${folderColor(cluster.colorIndex ?? 0, 0.35)};border-color:${folderColor(cluster.colorIndex ?? 0)}`
            : undefined}
          aria-pressed={view.cluster === cluster.id}
          title={cluster.label}
          onclick={() => focusCluster(cluster.id)}
        >
          <span class="truncate">{cluster.label}</span>
          {#if spansFolders(cluster.nodes)}
            <span
              class="shrink-0"
              title="Spans more than one directory"
              aria-label="spans directories"
            >
              ✳
            </span>
          {/if}
          <span class="shrink-0 opacity-60">{cluster.nodes.length}</span>
        </button>
      {/each}

      {#if view.cluster !== null}
        <button
          type="button"
          class="btn btn-ghost btn-xs"
          onclick={() => focusCluster(null)}
        >
          clear
        </button>
      {/if}
    </div>
  </div>
{/if}
