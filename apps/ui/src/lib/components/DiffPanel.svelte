<script lang="ts">
  import type { ChangedFile, Snapshot } from "@vibespector/schema";
  import { deriveBlastRadius, diffTotals, type BlastRelation } from "../graph/blast.js";
  import { select, view } from "../state/view.svelte.js";
  import EmptyState from "./EmptyState.svelte";

  interface Props {
    snapshot: Snapshot;
  }

  const { snapshot }: Props = $props();

  const radius = $derived(deriveBlastRadius(snapshot));
  const git = $derived(snapshot.git);
  const totals = $derived(diffTotals(git?.changed ?? []));

  const STATUS_TONE: Record<ChangedFile["status"], string> = {
    added: "text-success",
    modified: "text-warning",
    deleted: "text-error",
    renamed: "text-info",
    untracked: "text-success",
  };

  /**
   * Short labels, written out rather than truncated.
   *
   * Slicing the status to fit turned `untracked` into `untracke`, which reads
   * as a typo in the tool rather than as an abbreviation.
   */
  const STATUS_LABEL: Record<ChangedFile["status"], string> = {
    added: "added",
    modified: "edited",
    deleted: "deleted",
    renamed: "renamed",
    untracked: "new",
  };

  /**
   * What each tier costs, said in the same words the analysis reasons in.
   *
   * The tiers are the whole point of the panel. One undifferentiated number
   * would be technically true and useless — a change to a type definition
   * "affects" every module importing that type, and none of them ship different
   * bytes.
   */
  const TIERS: Array<{
    key: Exclude<BlastRelation, "none">;
    title: string;
    blurb: string;
    of: (r: typeof radius) => string[];
  }> = [
    {
      key: "changed",
      title: "Changed",
      blurb: "Files this diff edits.",
      of: (r) => r.changed,
    },
    {
      key: "downstream",
      title: "Downstream",
      blurb: "Import what changed, transitively. These rebuild.",
      of: (r) => r.downstream,
    },
    {
      key: "rpc",
      title: "Across an RPC boundary",
      blurb:
        "Call a changed server action. The code never shipped in their bundle, " +
        "so nothing rebuilds — but the contract just moved.",
      of: (r) => r.rpc,
    },
    {
      key: "type",
      title: "Type-only",
      blurb:
        "Reach the change through `import type` alone. Those edges are erased " +
        "at build time: this is a recompile, not a rebuild.",
      of: (r) => r.typeOnly,
    },
  ];
</script>

{#if !radius.available}
  <EmptyState
    title="No diff to show"
    body="Diff mode projects your working-tree changes onto the module graph. This snapshot has no git context — run `vibespector scan` inside a repository, or pass `--since <ref>`."
    detail={snapshot.stages.find((stage) => stage.stage === "06-git")?.note}
    tone="warning"
  />
{:else if radius.changed.length === 0 && radius.untracked.length === 0}
  <EmptyState
    title="Nothing has changed"
    body={git?.mode === "since"
      ? `Nothing differs between \`${git.base}\` and HEAD.`
      : "The working tree is clean."}
  />
{:else}
  <div class="flex h-full min-h-0 flex-col">
    <div
      class="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-base-300 px-4 py-2 text-xs"
    >
      <span class="text-base-content/50">
        {git?.mode === "since" ? `since ${git.base}` : "working tree"}
        {#if git?.branch}
          <span class="font-mono">· {git.branch}</span>
        {/if}
      </span>
      <span class="font-mono">
        <span class="text-success">+{totals.added}</span>
        <span class="text-error">−{totals.removed}</span>
      </span>
      <span class="text-base-content/50">
        <span class="font-mono text-base-content">{radius.downstream.length}</span>
        downstream
      </span>
    </div>

    <div class="min-h-0 flex-1 overflow-auto">
      {#each TIERS as tier (tier.key)}
        {@const paths = tier.of(radius)}
        {#if paths.length > 0}
          <section class="border-b border-base-300">
            <header class="bg-base-200/50 px-4 py-2">
              <h2 class="text-xs font-medium tracking-wide uppercase">
                {tier.title}
                <span class="ml-1 font-mono normal-case text-base-content/40">
                  {paths.length}
                </span>
              </h2>
              <p class="mt-0.5 text-xs text-base-content/50">{tier.blurb}</p>
            </header>

            <ul>
              {#each paths as path (path)}
                {@const file = git?.changed.find((entry) => entry.path === path)}
                <li>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2 px-4 py-1 text-left hover:bg-base-200"
                    class:bg-base-300={view.selected === path}
                    onclick={() => select(path)}
                  >
                    {#if file}
                      <span
                        class="w-14 shrink-0 font-mono text-xs {STATUS_TONE[file.status]}"
                        title={file.status}
                      >
                        {STATUS_LABEL[file.status]}
                      </span>
                    {/if}
                    <span class="truncate font-mono text-xs" title={path}>{path}</span>
                    {#if file && file.status !== "untracked"}
                      <span class="ml-auto shrink-0 font-mono text-xs">
                        <span class="text-success">+{file.added}</span>
                        <span class="text-error">−{file.removed}</span>
                      </span>
                    {/if}
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      {/each}

      {#if radius.untracked.length > 0}
        <section class="border-b border-base-300">
          <header class="bg-base-200/50 px-4 py-2">
            <h2 class="text-xs font-medium tracking-wide uppercase">
              Outside the graph
              <span class="ml-1 font-mono normal-case text-base-content/40">
                {radius.untracked.length}
              </span>
            </h2>
            <!-- Listed rather than hidden. A changed lockfile is a real change
                 with a real blast radius; it is just not one the module graph
                 can say anything about, and saying so beats saying nothing. -->
            <p class="mt-0.5 text-xs text-base-content/50">
              Changed, but not JavaScript or TypeScript modules — nothing downstream
              can be computed for them.
            </p>
          </header>
          <ul class="px-4 py-1">
            {#each radius.untracked as path (path)}
              <li class="truncate font-mono text-xs text-base-content/50">{path}</li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if git && git.coChange.length > 0}
        <section>
          <header class="bg-base-200/50 px-4 py-2">
            <h2 class="text-xs font-medium tracking-wide uppercase">Committed together</h2>
            <!-- The one coupling signal static analysis cannot see. Two files
                 with no import edge that always move in lockstep almost always
                 share a contract nobody wrote down. -->
            <p class="mt-0.5 text-xs text-base-content/50">
              Pairs that keep changing in the same commit, across the last
              {git.sampledCommits} sampled.
            </p>
          </header>
          <ul class="px-4 py-1">
            {#each git.coChange.slice(0, 20) as pair (pair.a + pair.b)}
              <li class="flex items-baseline gap-2 py-0.5 text-xs">
                <span class="font-mono text-base-content/40">{pair.count}×</span>
                <span class="truncate font-mono">{pair.a}</span>
                <span class="text-base-content/30">↔</span>
                <span class="truncate font-mono">{pair.b}</span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  </div>
{/if}
