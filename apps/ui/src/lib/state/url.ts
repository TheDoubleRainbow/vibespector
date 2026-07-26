export const MODES = ["overview", "dead", "diff"] as const;
export type Mode = (typeof MODES)[number];

export interface ViewParams {
  mode: Mode;
  query: string;
  folders: string[];
  selected: string | null;
}

export const DEFAULT_VIEW: ViewParams = {
  mode: "overview",
  query: "",
  folders: [],
  selected: null,
};

/**
 * Reads view state out of a query string.
 *
 * The URL is the single source of truth for what you are looking at, which is
 * what makes a view shareable and the browser's back button meaningful. Keeping
 * the codec pure and separate from the store is what lets both properties be
 * tested without a browser.
 */
export function decodeView(search: string): ViewParams {
  const params = new URLSearchParams(search);
  const mode = params.get("mode");
  const folders = params.get("folders");

  return {
    mode: isMode(mode) ? mode : DEFAULT_VIEW.mode,
    query: params.get("q") ?? "",
    folders: folders === null || folders === "" ? [] : folders.split(","),
    selected: params.get("sel"),
  };
}

/**
 * Writes view state back out, omitting anything at its default.
 *
 * A URL that reads `?mode=overview&q=&folders=&sel=` for the landing state is
 * noise in every screenshot and bug report; only what has been changed is worth
 * carrying.
 */
export function encodeView(view: ViewParams): string {
  const params = new URLSearchParams();
  if (view.mode !== DEFAULT_VIEW.mode) params.set("mode", view.mode);
  if (view.query !== "") params.set("q", view.query);
  if (view.folders.length > 0) params.set("folders", view.folders.join(","));
  if (view.selected !== null) params.set("sel", view.selected);

  const encoded = params.toString();
  return encoded === "" ? "" : `?${encoded}`;
}

export function isMode(value: unknown): value is Mode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}
