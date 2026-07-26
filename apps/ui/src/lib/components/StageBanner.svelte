<script lang="ts">
  import type { StageReport } from "@vibespector/schema";

  interface Props {
    stages: StageReport[];
  }

  const { stages }: Props = $props();

  /**
   * Only stages that failed. A skipped stage was a decision; a failed one is a
   * hole in the picture the user is about to draw conclusions from, and saying
   * so is strictly better than rendering a confidently incomplete view.
   */
  const failed = $derived(stages.filter((stage) => !stage.ok));
</script>

{#if failed.length > 0}
  <div class="border-b border-warning/30 bg-warning/10 px-4 py-2 text-xs">
    <p class="font-medium text-warning">
      This snapshot is incomplete — {failed.length}
      {failed.length === 1 ? "stage" : "stages"} did not finish.
    </p>
    <ul class="mt-1 space-y-0.5 text-base-content/60">
      {#each failed as stage (stage.stage)}
        <li class="font-mono">
          {stage.stage}: {stage.error?.message ?? "unknown error"}
        </li>
      {/each}
    </ul>
  </div>
{/if}
