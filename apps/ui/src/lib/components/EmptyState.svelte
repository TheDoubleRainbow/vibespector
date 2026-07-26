<script lang="ts">
  interface Props {
    title: string;
    body?: string;
    /** Rendered verbatim under the body — a reason, a path, a stack. */
    detail?: string;
    tone?: "neutral" | "warning" | "error";
  }

  const { title, body, detail, tone = "neutral" }: Props = $props();

  const toneClass = $derived(
    tone === "error"
      ? "text-error"
      : tone === "warning"
        ? "text-warning"
        : "text-base-content/60",
  );
</script>

<div class="flex h-full flex-col items-center justify-center gap-2 p-10 text-center">
  <p class="text-sm font-medium {toneClass}">{title}</p>
  {#if body}
    <p class="max-w-md text-sm text-base-content/50">{body}</p>
  {/if}
  {#if detail}
    <pre
      class="mt-2 max-w-2xl overflow-x-auto rounded-box bg-base-200 p-3 text-left text-xs
             text-base-content/60">{detail}</pre>
  {/if}
</div>
