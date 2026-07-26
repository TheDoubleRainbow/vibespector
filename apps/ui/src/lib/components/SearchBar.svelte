<script lang="ts">
  import { setQuery, view } from "../state/view.svelte.js";

  interface Props {
    /** How many nodes survive the current filters, for the live result count. */
    matched: number;
    total: number;
  }

  const { matched, total }: Props = $props();

  let input = $state<HTMLInputElement>();

  /**
   * `/` focuses the search box, the convention every code-browsing tool shares.
   * Guarded so it does not steal the keystroke from a field you are typing in.
   */
  function onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const typing =
      target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

    if (event.key === "/" && !typing) {
      event.preventDefault();
      input?.focus();
    } else if (event.key === "Escape" && typing) {
      setQuery("");
      input?.blur();
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<label class="input input-sm w-full">
  <span class="text-base-content/40" aria-hidden="true">⌕</span>
  <input
    bind:this={input}
    type="search"
    placeholder="Filter by path…"
    aria-label="Filter files by path"
    value={view.query}
    oninput={(event) => setQuery(event.currentTarget.value)}
  />
  <span class="font-mono text-xs text-base-content/40">
    {#if view.query || matched !== total}
      {matched}/{total}
    {:else}
      /
    {/if}
  </span>
</label>
