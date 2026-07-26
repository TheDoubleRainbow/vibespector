<script lang="ts">
  import type { Snapshot } from "@vibespector/schema";
  import { deriveDetail, edgeLabel, type Neighbour } from "../detail.js";
  import { select, view } from "../state/view.svelte.js";
  import PropsTable from "./PropsTable.svelte";

  interface Props {
    snapshot: Snapshot;
  }

  const { snapshot }: Props = $props();

  const detail = $derived(deriveDetail(snapshot, view.selected));

  const RUNTIME_TONE: Record<string, string> = {
    client: "badge-info",
    server: "badge-success",
    shared: "badge-warning",
    unknown: "badge-ghost",
  };

  /**
   * `unknown` is a real answer, not a missing one.
   *
   * A module reached by no entry point runs nowhere, and the drawer says so
   * rather than leaving a blank the reader has to interpret.
   */
  const RUNTIME_HINT: Record<string, string> = {
    client: "Reachable from a client entry point.",
    server: "Reachable only from the server graph.",
    shared: "Pulled into both graphs — a `window` reference here breaks server rendering.",
    unknown: "Nothing reachable imports this, so it runs nowhere.",
  };
</script>

{#if detail !== null}
  <aside
    class="flex w-full min-w-0 flex-col overflow-auto border-l border-base-300 bg-base-100
           lg:w-96"
    aria-label="File detail"
  >
    <header class="sticky top-0 z-10 border-b border-base-300 bg-base-100 px-3 py-2.5">
      <div class="flex items-start gap-2">
        <div class="min-w-0 flex-1">
          <p class="truncate font-mono text-sm font-medium" title={detail.node.id}>
            {detail.node.name}
          </p>
          <p class="truncate font-mono text-xs text-base-content/40" title={detail.node.id}>
            {detail.node.folder || "(root)"}
          </p>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-xs"
          aria-label="Close detail"
          onclick={() => select(detail.node.id)}
        >
          ✕
        </button>
      </div>

      <div class="mt-2 flex flex-wrap items-center gap-1.5">
        <span class="badge badge-sm badge-outline font-mono">{detail.node.kind}</span>
        <span
          class="badge badge-sm {RUNTIME_TONE[detail.node.runtime] ?? 'badge-ghost'}"
          title={RUNTIME_HINT[detail.node.runtime]}
        >
          {detail.node.runtime}
        </span>
        {#if detail.node.loc !== undefined}
          <span class="text-xs text-base-content/40">{detail.node.loc} lines</span>
        {/if}
        {#if detail.node.classifiedBy && detail.node.classifiedBy !== "none"}
          <span class="text-xs text-base-content/30">via {detail.node.classifiedBy}</span>
        {/if}
      </div>
    </header>

    {#if detail.node.entryPoint}
      <!-- The reason is rendered verbatim, because "why is this one never
           flagged?" is the first question a dead-code report has to answer. -->
      <p class="border-b border-base-300 bg-base-200/60 px-3 py-2 text-xs">
        <span class="font-medium">Entry point</span>
        <span class="text-base-content/60"> — {detail.node.entryPoint.reason}</span>
      </p>
    {/if}

    {#if detail.node.doc}
      <p class="border-b border-base-300 px-3 py-2 text-xs whitespace-pre-line text-base-content/70">
        {detail.node.doc}
      </p>
    {/if}

    {#if detail.issues.length > 0}
      <section class="border-b border-base-300 px-3 py-2">
        <h3 class="text-xs font-medium tracking-wide text-base-content/40 uppercase">
          Findings
        </h3>
        <ul class="mt-1 space-y-1.5">
          {#each detail.issues as issue (issue.id)}
            <li class="text-xs">
              <span class="badge badge-xs badge-warning font-mono">{issue.type}</span>
              <span class="ml-1 text-base-content/60">{issue.reason}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#each detail.symbols as symbol (symbol.name + String(symbol.isDefault))}
      <section class="border-b border-base-300">
        <div class="flex flex-wrap items-baseline gap-1.5 px-3 pt-2">
          <span class="font-mono text-sm">{symbol.name}</span>
          <span class="badge badge-xs badge-ghost font-mono">{symbol.kind}</span>
          {#if symbol.isDefault}
            <span class="badge badge-xs badge-ghost">default</span>
          {/if}
          {#if symbol.used === false}
            <span class="badge badge-xs badge-warning">unused</span>
          {/if}
          <span class="ml-auto font-mono text-xs text-base-content/30">
            :{symbol.line}
          </span>
        </div>

        {#if symbol.doc}
          <p class="px-3 pt-1 text-xs whitespace-pre-line text-base-content/60">
            {symbol.doc}
          </p>
        {/if}

        {#if symbol.kind === "component"}
          <div class="pt-1 pb-2">
            <PropsTable props={symbol.props ?? []} resolution={symbol.propsResolution} />
          </div>
        {:else}
          <div class="pb-2"></div>
        {/if}
      </section>
    {/each}

    {#snippet neighbours(title: string, list: Neighbour[], empty: string)}
      <section class="border-b border-base-300 px-3 py-2">
        <h3 class="text-xs font-medium tracking-wide text-base-content/40 uppercase">
          {title}
          <span class="font-mono normal-case">({list.length})</span>
        </h3>
        {#if list.length === 0}
          <p class="mt-1 text-xs text-base-content/40">{empty}</p>
        {:else}
          <ul class="mt-1 space-y-0.5">
            {#each list as neighbour (neighbour.id + neighbour.kind)}
              {@const label = edgeLabel(neighbour.kind)}
              <li>
                <button
                  type="button"
                  class="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left
                         hover:bg-base-200"
                  onclick={() => select(neighbour.id)}
                >
                  <span class="truncate font-mono text-xs" title={neighbour.id}>
                    {neighbour.id}
                  </span>
                  {#if label}
                    <span class="badge badge-xs badge-ghost shrink-0 font-mono">
                      {label}
                    </span>
                  {/if}
                  {#if neighbour.crossesBoundary}
                    <span
                      class="badge badge-xs badge-warning shrink-0"
                      title="Crosses the client/server boundary"
                    >
                      boundary
                    </span>
                  {/if}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/snippet}

    {@render neighbours(
      "Imports",
      detail.imports,
      "Imports nothing inside this project.",
    )}
    {@render neighbours(
      "Imported by",
      detail.importedBy,
      detail.node.entryPoint
        ? "Nothing imports it — the framework loads it by convention."
        : "Nothing imports it.",
    )}

    {#if detail.node.thirdParty.length > 0 || detail.node.builtin.length > 0}
      <section class="px-3 py-2">
        <h3 class="text-xs font-medium tracking-wide text-base-content/40 uppercase">
          Packages
        </h3>
        <div class="mt-1 flex flex-wrap gap-1">
          {#each detail.node.thirdParty as name (name)}
            <span class="badge badge-xs badge-outline font-mono">{name}</span>
          {/each}
          {#each detail.node.builtin as name (name)}
            <span class="badge badge-xs badge-ghost font-mono">node:{name}</span>
          {/each}
        </div>
      </section>
    {/if}
  </aside>
{/if}
