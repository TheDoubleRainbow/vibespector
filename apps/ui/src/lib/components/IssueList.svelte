<script lang="ts">
  import type { Issue } from "@vibespector/schema";
  import { select, view } from "../state/view.svelte.js";
  import EmptyState from "./EmptyState.svelte";

  interface Props {
    issues: Issue[];
  }

  const { issues }: Props = $props();

  const TONE: Record<Issue["severity"], string> = {
    error: "badge-error",
    warning: "badge-warning",
    info: "badge-info",
  };

  const ordered = $derived(
    [...issues].sort((a, b) => rank(b.severity) - rank(a.severity)),
  );

  function rank(severity: Issue["severity"]): number {
    return severity === "error" ? 2 : severity === "warning" ? 1 : 0;
  }
</script>

{#if ordered.length === 0}
  <EmptyState
    title="No issues found"
    body="Dead-code and cycle detection arrive in milestone 6. Until then this lists only what the module graph itself can prove — unresolved imports."
  />
{:else}
  <ul class="divide-y divide-base-300 overflow-auto">
    {#each ordered as issue (issue.id)}
      <li class="px-3 py-2.5">
        <div class="flex items-start gap-2">
          <span class="badge badge-xs {TONE[issue.severity]} mt-1 shrink-0">
            {issue.type}
          </span>
          <div class="min-w-0 flex-1">
            <p class="font-mono text-xs break-words">{issue.message}</p>
            <!-- Rendered verbatim: a finding that cannot explain itself gets
                 ignored after the first false positive. -->
            <p class="mt-1 text-xs text-base-content/50">{issue.reason}</p>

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
              <span class="text-xs text-base-content/30">{issue.detectedBy}</span>
              {#if issue.confidence < 0.8}
                <span class="text-xs text-warning">
                  worth checking — {Math.round(issue.confidence * 100)}% confident
                </span>
              {/if}
            </div>
          </div>
        </div>
      </li>
    {/each}
  </ul>
{/if}
