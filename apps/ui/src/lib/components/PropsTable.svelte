<script lang="ts">
  import type { PropInfo, PropsResolution } from "@vibespector/schema";

  interface Props {
    props: PropInfo[];
    resolution: PropsResolution | undefined;
  }

  const { props, resolution }: Props = $props();
</script>

{#if resolution === "unresolved"}
  <!--
    An empty table with an explanation, rather than a partial list.

    Showing the three props we happened to be able to read, as though that were
    the component's whole surface, is worse than admitting we could not work it
    out — a prop table you have to double-check against the source is a prop
    table that costs more than it saves.
  -->
  <p class="px-3 py-2 text-xs text-base-content/50">
    Props could not be resolved. They come from a construct this version does not
    expand — <code class="font-mono">ComponentProps&lt;typeof X&gt;</code>, a spread,
    a higher-order component or a generic.
  </p>
{:else if props.length === 0}
  <p class="px-3 py-2 text-xs text-base-content/50">Takes no props.</p>
{:else}
  {#if resolution === "partial"}
    <p class="px-3 pt-2 text-xs text-warning">
      Partial — some props could not be read from this file alone.
    </p>
  {/if}

  <table class="w-full table-fixed text-xs">
    <thead>
      <tr class="text-left text-base-content/40">
        <th class="w-2/5 px-3 py-1 font-medium">prop</th>
        <th class="px-3 py-1 font-medium">type</th>
        <th class="w-24 px-3 py-1 font-medium">default</th>
      </tr>
    </thead>
    <tbody class="align-top">
      {#each props as prop (prop.name)}
        <tr class="border-t border-base-300/60">
          <td class="px-3 py-1.5">
            <span class="font-mono break-words">{prop.name}</span>
            {#if !prop.optional}
              <span class="text-error" title="required" aria-label="required">*</span>
            {/if}
            {#if prop.doc}
              <p class="mt-0.5 text-base-content/50">{prop.doc}</p>
            {/if}
          </td>
          <td class="px-3 py-1.5 font-mono break-words text-base-content/70">
            {prop.type}
          </td>
          <td class="px-3 py-1.5 font-mono break-words text-base-content/50">
            {prop.defaultValue ?? "—"}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
{/if}
