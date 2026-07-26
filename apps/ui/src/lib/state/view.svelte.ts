import { DEFAULT_VIEW, decodeView, encodeView, type Mode, type ViewParams } from "./url.js";

/**
 * What the user is currently looking at.
 *
 * A `$state` object rather than exported `$state` variables: mutating
 * properties of one object crosses module boundaries cleanly, where a
 * reassigned exported binding does not.
 */
export const view = $state<ViewParams>({ ...DEFAULT_VIEW });

/**
 * Writes the current view into the address bar.
 *
 * Which history verb to use is decided by the caller, not inferred from a diff
 * inside an effect, and that is the whole point of doing it here:
 *
 * - **Mode and selection push.** They are the steps a reader thinks of as
 *   navigation, so back should undo them one at a time.
 * - **Query and folders replace.** Typing eight characters into the search box
 *   must not bury the previous view under eight history entries.
 *
 * An earlier version derived `push` vs `replace` by comparing against the
 * previous value from inside an effect. It was wrong in a way that only showed
 * up in a browser — effects re-run for reasons unrelated to the change you care
 * about, and by the time one ran the "previous" value had already caught up.
 * The call site always knows what kind of change it is making; asking it is
 * both simpler and correct.
 */
function commit(navigation: boolean): void {
  const next = `${window.location.pathname}${encodeView(view)}`;
  if (next === `${window.location.pathname}${window.location.search}`) return;

  if (navigation) window.history.pushState(null, "", next);
  else window.history.replaceState(null, "", next);
}

export function setMode(mode: Mode): void {
  view.mode = mode;
  commit(true);
}

export function setQuery(query: string): void {
  view.query = query;
  commit(false);
}

export function toggleFolder(path: string): void {
  view.folders = view.folders.includes(path)
    ? view.folders.filter((folder) => folder !== path)
    : [...view.folders, path];
  commit(false);
}

export function clearFolders(): void {
  view.folders = [];
  commit(false);
}

/** Clicking the focused cluster again clears it, as with a selected file. */
export function focusCluster(id: string | null): void {
  view.cluster = view.cluster === id ? null : id;
  commit(false);
}

/** Clicking the selected file again deselects it, so there is always a way out. */
export function select(path: string | null): void {
  view.selected = view.selected === path ? null : path;
  commit(true);
}

function apply(next: ViewParams): void {
  view.mode = next.mode;
  view.query = next.query;
  view.folders = next.folders;
  view.cluster = next.cluster;
  view.selected = next.selected;
}

/**
 * Reads the opening view out of the URL. Call once, before mounting.
 *
 * Deliberately not inside an effect. Assigning to a property of a `$state`
 * proxy reads it first, so an effect that seeds the view from the URL ends up
 * subscribed to every field it writes — and then re-runs on the user's next
 * click and overwrites it with whatever the URL still said. The symptom is a UI
 * where filters work and mode tabs silently do nothing.
 *
 * Bootstrapping happens once, so it is not reactive work.
 */
export function initView(): void {
  apply(decodeView(window.location.search));
}

/**
 * Applies the URL whenever the user moves through history.
 *
 * The inbound half of the contract; {@link commit} is the outbound half. Nothing
 * here writes to history, so the two directions cannot fight each other.
 */
export function watchHistory(): () => void {
  const onPop = (): void => apply(decodeView(window.location.search));
  window.addEventListener("popstate", onPop);
  return () => window.removeEventListener("popstate", onPop);
}
