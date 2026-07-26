import type { NodeKind } from "@vibespector/schema";

export interface RouteFile {
  /** Node id. */
  path: string;
  kind: NodeKind;
  /** Human-readable, rendered verbatim as the entry-point reason. */
  reason: string;
}

/**
 * Next's convention files — the ones the framework loads by filename.
 *
 * These are the entire dead-code story for a Next project. Every one of them
 * has zero importers by design: `app/page.tsx` is rendered because of where it
 * sits, not because anything referenced it. An analyzer that only knows about
 * imports calls all of them dead, which is the single failure that makes a
 * dead-code tool untrustworthy — the first report a user reads would tell them
 * to delete their application.
 */
const APP_ROUTER_FILES: ReadonlyMap<string, { kind: NodeKind; reason: string }> = new Map(
  [
    ["page", { kind: "page" as NodeKind, reason: "App Router page" }],
    ["route", { kind: "api-route" as NodeKind, reason: "App Router route handler" }],
    ["layout", { kind: "layout" as NodeKind, reason: "App Router layout" }],
    // `loading`, `error` and friends are all layout-shaped: they wrap or replace
    // a page's content rather than being one. `NodeKind` deliberately does not
    // grow a member per Next filename — the useful distinction for a reader is
    // "page vs. the chrome around it", and five near-identical colours would
    // encode noise.
    ["loading", { kind: "layout" as NodeKind, reason: "App Router loading UI" }],
    ["error", { kind: "layout" as NodeKind, reason: "App Router error UI" }],
    [
      "global-error",
      { kind: "layout" as NodeKind, reason: "App Router global error UI" },
    ],
    ["not-found", { kind: "layout" as NodeKind, reason: "App Router not-found UI" }],
    ["template", { kind: "layout" as NodeKind, reason: "App Router template" }],
    ["default", { kind: "layout" as NodeKind, reason: "App Router parallel-route default" }],
  ],
);

/** Pages Router files that are framework hooks rather than routes. */
const PAGES_ROUTER_SPECIAL: ReadonlyMap<string, string> = new Map([
  ["_app", "Pages Router custom App"],
  ["_document", "Pages Router custom Document"],
  ["_error", "Pages Router error page"],
  ["middleware", "Next middleware"],
]);

const MODULE_EXTENSION = /\.[cm]?[jt]sx?$/;

/**
 * Classifies a node id as a Next convention file, or not at all.
 *
 * Both router layouts are recognised, and both `src/`-prefixed and root-level
 * placement, because all four combinations exist in the wild and a project
 * migrating between them has some of each at once.
 */
export function routeFileOf(id: string): RouteFile | undefined {
  const stem = basename(id).replace(MODULE_EXTENSION, "");
  if (stem === basename(id)) return undefined;

  if (/^(src\/)?middleware\.[cm]?[jt]s$/.test(id)) {
    return { path: id, kind: "middleware", reason: "Next middleware" };
  }
  if (/^(src\/)?instrumentation(-client)?\.[cm]?[jt]s$/.test(id)) {
    return {
      path: id,
      kind: "middleware",
      reason: "Next instrumentation hook",
    };
  }
  if (/^next\.config\.[cm]?[jt]s$/.test(id)) {
    return { path: id, kind: "config", reason: "Next configuration" };
  }

  const appDir = segmentPrefix(id, "app");
  if (appDir !== undefined) {
    const match = APP_ROUTER_FILES.get(stem);
    if (match === undefined) return undefined;
    // The root layout is worth naming separately: it is the one file in an App
    // Router project that is always present and always loaded.
    const isRoot = stem === "layout" && dirname(id) === appDir;
    return {
      path: id,
      kind: match.kind,
      reason: isRoot ? "App Router root layout" : match.reason,
    };
  }

  const pagesDir = segmentPrefix(id, "pages");
  if (pagesDir !== undefined) {
    const special = PAGES_ROUTER_SPECIAL.get(stem);
    if (special !== undefined) {
      return { path: id, kind: stem === "_app" ? "layout" : "page", reason: special };
    }
    // Everything else under `pages/` is a route, and everything under
    // `pages/api/` is an API route. Unlike the App Router there is no filename
    // to check: placement alone makes a file a route.
    const isApi = id.startsWith(`${pagesDir}/api/`);
    return {
      path: id,
      kind: isApi ? "api-route" : "page",
      reason: isApi ? "Pages Router API route" : "Pages Router page",
    };
  }

  return undefined;
}

/**
 * The `app` or `pages` directory a file lives under, at the root or under `src`.
 *
 * Anchored rather than searched: a `src/components/pages/List.tsx` is a
 * component in a folder called `pages`, and treating it as a route would make
 * every such file an entry point that can never be reported unused.
 */
function segmentPrefix(id: string, segment: "app" | "pages"): string | undefined {
  if (id.startsWith(`${segment}/`)) return segment;
  if (id.startsWith(`src/${segment}/`)) return `src/${segment}`;
  return undefined;
}

function basename(id: string): string {
  const slash = id.lastIndexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}

function dirname(id: string): string {
  const slash = id.lastIndexOf("/");
  return slash === -1 ? "" : id.slice(0, slash);
}
