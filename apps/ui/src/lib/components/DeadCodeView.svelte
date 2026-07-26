<script lang="ts">
  import type { Issue, Snapshot } from "@vibespector/schema";
  import { deriveDeadCode, unavailableReason } from "../deadcode.js";
  import {
    dismissed,
    loadDismissed,
    setDismissed,
  } from "../state/dismissed.svelte.js";
  import { select, view } from "../state/view.svelte.js";
  import EmptyState from "./EmptyState.svelte";

  interface Props {
    snapshot: Snapshot;
  }

  const { snapshot }: Props = $props();

  let showDismissed = $state(false);

  $effect(() => {
    if (!dismissed.loaded) void loadDismissed();
  });

  const report = $derived(deriveDeadCode(snapshot, dismissed.ids));
  const reason = $derived(unavailableReason(snapshot));

  const TONE: Record<Issue["severity"], string> = {
    error: "badge-error",
    warning: "badge-warning",
    info: "badge-info",
  };
</script>

{#if report.unavailable}
  <EmptyState
    title="Dead-code analysis did not run"
    body="The rest of the snapshot is unaffected — the module graph and the overview are complete."
    detail={reason}
    tone="warning"
  />
{:else}
  <div class="flex h-full min-h-0 flex-col">
    <div
      class="flex flex-wrap items-center gap-3 border-b border-base-300 px-4 py-2 text-xs"
    >
      <p>
        <span class="font-mono text-sm">{report.total}</span>
        <span class="text-base-content/50">
          {report.total === 1 ? "finding" : "findings"}
        </span>
      </p>

      {#if report.dismissedTotal > 0}
        <label class="flex cursor-pointer items-center gap-1.5 text-base-content/50">
          <input
            type="checkbox"
            class="checkbox checkbox-xs"
            bind:checked={showDismissed}
          />
          show {report.dismissedTotal} dismissed
        </label>
      {/if}

      <!-- Where the decisions live, said out loud. Dismissals belong to the
           codebase rather than to the browser, and the file is the thing a
           second person will find in review. -->
      <span class="ml-auto font-mono text-base-content/30">
        .vibespector/dismissed.json
      </span>
    </div>

    {#if dismissed.error}
      <p class="border-b border-error/30 bg-error/10 px-4 py-2 text-xs text-error">
        {dismissed.error}
      </p>
    {/if}

    {#if report.total === 0 && !showDismissed}
      <EmptyState
        title="Nothing to delete"
        body="Every file is reachable, every export is imported, and every declared dependency is used."
      />
    {:else}
      <div class="min-h-0 flex-1 overflow-auto">
        {#each report.sections as section (section.type)}
          {@const visible = showDismissed
            ? [...section.issues, ...section.dismissed]
            : section.issues}
          {#if visible.length > 0}
            <section class="border-b border-base-300">
              <header class="bg-base-200/50 px-4 py-2">
                <h2 class="text-xs font-medium tracking-wide uppercase">
                  {section.title}
                  <span class="ml-1 font-mono normal-case text-base-content/40">
                    {section.issues.length}
                  </span>
                </h2>
                <p class="mt-0.5 text-xs text-base-content/50">{section.blurb}</p>
              </header>

              <ul class="divide-y divide-base-300/60">
                {#each visible as issue (issue.id)}
                  {@const isDismissed = dismissed.ids.has(issue.id)}
                  <li class="px-4 py-2.5" class:opacity-40={isDismissed}>
                    <div class="flex items-start gap-2">
                      <span class="badge badge-xs {TONE[issue.severity]} mt-1 shrink-0">
                        {issue.severity}
                      </span>

                      <div class="min-w-0 flex-1">
                        <p class="font-mono text-xs break-words">{issue.message}</p>
                        <!-- Rendered verbatim. A finding that cannot explain
                             itself gets ignored after the first false positive. -->
                        <p class="mt-1 text-xs whitespace-pre-line text-base-content/50">
                          {issue.reason}
                        </p>

                        <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {#each issue.nodes as node (node)}
                            <button
                              type="button"
                              class="badge badge-ghost badge-xs font-mono"
                              class:badge-primary={view.selected === node}
                              onclick={() => select(node)}
                            >
                              {node}
                            </button>
                          {/each}
                          <span class="text-xs text-base-content/30">
                            {issue.detectedBy}
                          </span>
                          {#if issue.confidence < 0.8}
                            <span class="text-xs text-warning">
                              worth checking — {Math.round(issue.confidence * 100)}% confident
                            </span>
                          {/if}
                        </div>
                      </div>

                      <button
                        type="button"
                        class="btn btn-ghost btn-xs shrink-0"
                        onclick={() => void setDismissed(issue.id, !isDismissed)}
                      >
                        {isDismissed ? "restore" : "dismiss"}
                      </button>
                    </div>
                  </li>
                {/each}
              </ul>
            </section>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
{/if}
