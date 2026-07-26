import { SvelteSet } from "svelte/reactivity";

export interface DismissedStore {
  /** Issue ids the user has hidden. */
  ids: SvelteSet<string>;
  /** True once the first read has completed, successfully or not. */
  loaded: boolean;
  /** Set when the server refused a read or a write. */
  error: string | null;
}

export const dismissed = $state<DismissedStore>({
  ids: new SvelteSet<string>(),
  loaded: false,
  error: null,
});

interface DismissedResponse {
  dismissed?: Array<{ id?: unknown }>;
}

/**
 * Loads dismissals from the server.
 *
 * A failure here is never fatal. The worst case of not loading them is that
 * findings the user had hidden come back — visible, obvious and recoverable —
 * where refusing to render dead-code mode over it would not be.
 */
export async function loadDismissed(url = "/api/dismissed"): Promise<void> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`The server answered ${response.status}.`);

    const body = (await response.json()) as DismissedResponse;
    dismissed.ids.clear();
    for (const entry of body.dismissed ?? []) {
      if (typeof entry?.id === "string") dismissed.ids.add(entry.id);
    }
    dismissed.error = null;
  } catch (cause) {
    dismissed.error = cause instanceof Error ? cause.message : String(cause);
  } finally {
    dismissed.loaded = true;
  }
}

/**
 * Hides or restores one finding, writing through to the project.
 *
 * The local set is updated first so the list reacts on the click rather than on
 * the round trip, and rolled back if the write fails — a dismissal that appears
 * to work and is gone after a reload is worse than one that visibly refuses.
 */
export async function setDismissed(
  id: string,
  hidden: boolean,
  url = "/api/dismissed",
): Promise<void> {
  const had = dismissed.ids.has(id);
  if (hidden) dismissed.ids.add(id);
  else dismissed.ids.delete(id);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, dismissed: hidden }),
    });
    if (!response.ok) throw new Error(`The server answered ${response.status}.`);
    dismissed.error = null;
  } catch (cause) {
    if (had) dismissed.ids.add(id);
    else dismissed.ids.delete(id);
    dismissed.error =
      `Could not save that dismissal — ` +
      (cause instanceof Error ? cause.message : String(cause));
  }
}
