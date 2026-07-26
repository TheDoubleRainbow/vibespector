<script lang="ts">
  import { deriveDegrees } from "./lib/degrees.js";
  import { filterNodes } from "./lib/filter.js";
  import { scopeIds } from "./lib/scope.js";
  import type { Snapshot } from "@vibespector/schema";
  import { loadSnapshot, snapshotStore } from "./lib/state/snapshot.svelte.js";
  import { view, watchHistory } from "./lib/state/view.svelte.js";
  import type { Component } from "svelte";
  import ClusterChips from "./lib/components/ClusterChips.svelte";
  import DeadCodeView from "./lib/components/DeadCodeView.svelte";
  import DiffPanel from "./lib/components/DiffPanel.svelte";
  import DetailDrawer from "./lib/components/DetailDrawer.svelte";
  import EmptyState from "./lib/components/EmptyState.svelte";
  import FolderChips from "./lib/components/FolderChips.svelte";
  import IssueList from "./lib/components/IssueList.svelte";
  import SearchBar from "./lib/components/SearchBar.svelte";
  import StageBanner from "./lib/components/StageBanner.svelte";
  import TopBar from "./lib/components/TopBar.svelte";
  import TreeView from "./lib/components/TreeView.svelte";

  $effect(() => watchHistory());
  $effect(() => {
    void loadSnapshot();
  });

  const snapshot = $derived(snapshotStore.snapshot);
  const degrees = $derived(deriveDegrees(snapshot?.edges ?? []));
  const visible = $derived(
    filterNodes(snapshot?.nodes ?? [], {
      query: view.query,
      folders: view.folders,
      ids: scopeIds(snapshot, view.mode, view.cluster),
    }),
  );

  /**
   * The renderer arrives in its own chunk.
   *
   * GSAP and the graph code together are the largest thing the UI ships, and the
   * shell — top bar, tree, issues — is useful before any of it has loaded. Split
   * here rather than by route because there are no routes; this is the only
   * boundary in the app where the payload changes by an order of magnitude.
   */
  let GraphCanvas: Component<{ snapshot: Snapshot }> | undefined = $state();
  $effect(() => {
    void import("./lib/components/GraphCanvas.svelte").then((module) => {
      GraphCanvas = module.default;
    });
  });
</script>

<div class="flex h-full flex-col bg-base-100 text-base-content">
  {#if snapshotStore.status === "loading"}
    <EmptyState title="Loading snapshot…" />
  {:else if snapshotStore.status === "error" || snapshot === null}
    <EmptyState
      title="Could not read the snapshot"
      body="The UI refuses to render a snapshot it cannot fully understand — half a picture of a codebase is worse than none."
      detail={snapshotStore.error ?? undefined}
      tone="error"
    />
  {:else}
    <TopBar {snapshot} />
    <StageBanner stages={snapshot.stages} />

    {#if view.mode === "overview"}
      <div class="flex min-h-0 flex-1">
        <aside class="flex w-full min-w-0 flex-col border-r border-base-300 lg:w-[28rem]">
          <div class="flex flex-col gap-2 border-b border-base-300 px-3 py-2.5">
            <SearchBar matched={visible.length} total={snapshot.nodes.length} />
            <FolderChips {snapshot} />
            <ClusterChips {snapshot} />
          </div>
          <TreeView nodes={visible} {degrees} />
        </aside>

        <section class="hidden min-w-0 flex-1 flex-col lg:flex">
          <div class="min-h-0 flex-1">
            {#if GraphCanvas}
              <GraphCanvas {snapshot} />
            {:else}
              <EmptyState title="Loading the graph…" />
            {/if}
          </div>

          {#if snapshot.issues.length > 0}
            <div class="flex max-h-64 min-h-0 shrink-0 flex-col border-t border-base-300">
              <h2 class="border-b border-base-300 px-4 py-2 text-xs font-medium
                         tracking-wide text-base-content/50 uppercase">
                Issues
              </h2>
              <IssueList issues={snapshot.issues} />
            </div>
          {/if}
        </section>

        <DetailDrawer {snapshot} />
      </div>
    {:else if view.mode === "dead"}
      <div class="flex min-h-0 flex-1">
        <div class="min-w-0 flex-1">
          <DeadCodeView {snapshot} />
        </div>
        <DetailDrawer {snapshot} />
      </div>
    {:else}
      <div class="flex min-h-0 flex-1">
        <aside
          class="flex w-full min-w-0 flex-col border-r border-base-300 lg:w-[28rem]"
          aria-label="Diff"
        >
          <DiffPanel {snapshot} />
        </aside>

        <section class="hidden min-w-0 flex-1 lg:flex">
          {#if GraphCanvas}
            <GraphCanvas {snapshot} />
          {:else}
            <EmptyState title="Loading the graph…" />
          {/if}
        </section>

        <DetailDrawer {snapshot} />
      </div>
    {/if}
  {/if}
</div>
