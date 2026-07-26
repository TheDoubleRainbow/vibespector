import { builtinModules } from "node:module";
import { posix } from "node:path";
import { toPosix } from "@vibespector/schema";
import type { TsconfigInfo, WorkspacePackage } from "../context.js";

const BUILTINS = new Set(builtinModules);

/** Tried in order when a specifier omits its extension. */
const EXTENSION_CANDIDATES = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".d.ts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
];

/**
 * TypeScript lets an ESM import name the file it will *become* rather than the
 * file on disk, so `./user.js` has to find `user.ts`.
 */
const OUTPUT_TO_SOURCE: Record<string, readonly string[]> = {
  ".js": [".ts", ".tsx", ".js", ".jsx"],
  ".jsx": [".tsx", ".jsx"],
  ".mjs": [".mts", ".mjs"],
  ".cjs": [".cts", ".cjs"],
};

const INDEX_BASENAMES = ["index"];

export type ResolutionResult =
  | { kind: "file"; target: string }
  | { kind: "third-party"; name: string }
  | { kind: "builtin"; name: string }
  /** A first-party reference we deliberately do not model. Never an issue. */
  | { kind: "ignored"; why: string }
  | { kind: "unresolved"; why: string };

/**
 * Extensions the graph models. Anything else on a first-party specifier is a
 * stylesheet, an image, a JSON blob, or a component in a framework this version
 * does not analyze.
 */
const MODULE_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"]);

/**
 * Whether a specifier names something that is not a JS/TS module.
 *
 * `import "./app.css"` and `import App from "./App.svelte"` are both perfectly
 * correct code that this graph has no node for. Reporting them as unresolved
 * imports would be a false positive in the first ten seconds of running the
 * tool against any real project — and a dead-code report that cries wolf gets
 * uninstalled before it gets read.
 *
 * A specifier with no extension is excluded: `./utils/helper` pointing at a
 * deleted file is exactly the broken import worth reporting.
 */
function isNonModuleReference(specifier: string): boolean {
  const slash = specifier.lastIndexOf("/");
  const dot = specifier.lastIndexOf(".");
  if (dot <= slash + 1) return false;

  const extension = specifier.slice(dot).toLowerCase();
  return !MODULE_EXTENSIONS.has(extension);
}

function unresolvable(specifier: string, why: string): ResolutionResult {
  return isNonModuleReference(specifier)
    ? {
        kind: "ignored",
        why: `\`${specifier}\` is not a JavaScript or TypeScript module.`,
      }
    : { kind: "unresolved", why };
}

export interface ResolverInput {
  /** Every node id in the graph. Resolution only ever succeeds onto one of these. */
  files: ReadonlySet<string>;
  tsconfig: TsconfigInfo | undefined;
  workspaces: readonly WorkspacePackage[];
  /** Absolute project root, needed to express tsconfig `paths` as node ids. */
  root: string;
}

/**
 * Maps a specifier written in `fromId` onto a node id, a package, or nothing.
 *
 * Resolution is deliberately closed over the known file set instead of hitting
 * the filesystem: the graph can only contain files skott already walked, so
 * probing anything else would either invent nodes or waste syscalls.
 *
 * We do this ourselves rather than taking skott's adjacency at face value
 * because skott did not apply `compilerOptions.paths` for either fixture that
 * declares an alias — `@/components/Card` and `~/App` both arrive as
 * third-party packages — and it never resolves `workspace:*` names to files.
 * Between them those are most of the edges in a real React or Next repo.
 */
export function resolveSpecifier(
  fromId: string,
  specifier: string,
  input: ResolverInput,
): ResolutionResult {
  if (specifier.startsWith("node:")) {
    return { kind: "builtin", name: specifier.slice("node:".length) };
  }
  if (BUILTINS.has(specifier)) {
    return { kind: "builtin", name: specifier };
  }
  // Ignore non-module specifiers entirely rather than reporting them as broken.
  if (specifier.startsWith("data:") || specifier.startsWith("http:") || specifier.startsWith("https:")) {
    return { kind: "unresolved", why: `\`${specifier}\` is not a file specifier.` };
  }

  if (specifier.startsWith(".")) {
    const candidate = posix.join(posix.dirname(fromId), specifier);
    const target = probe(candidate, input.files);
    return target === undefined
      ? unresolvable(
          specifier,
          `Relative import \`${specifier}\` does not point at a file in the project.`,
        )
      : { kind: "file", target };
  }

  const aliased = resolveAlias(specifier, input);
  if (aliased !== undefined) return aliased;

  const workspace = resolveWorkspace(specifier, input);
  if (workspace !== undefined) return workspace;

  return { kind: "third-party", name: specifier };
}

/**
 * Applies `compilerOptions.paths`.
 *
 * Longest literal prefix wins, matching TypeScript: given both `@/*` and
 * `@/lib/*`, an import of `@/lib/x` must take the more specific rule.
 */
function resolveAlias(
  specifier: string,
  input: ResolverInput,
): ResolutionResult | undefined {
  const tsconfig = input.tsconfig;
  if (tsconfig === undefined) return undefined;

  let best: { prefix: string; suffix: string; targets: string[] } | undefined;

  for (const [pattern, targets] of Object.entries(tsconfig.paths)) {
    const star = pattern.indexOf("*");
    if (star === -1) {
      if (pattern === specifier && (best === undefined || pattern.length > best.prefix.length)) {
        best = { prefix: pattern, suffix: "", targets };
      }
      continue;
    }

    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue;
    if (specifier.length < prefix.length + suffix.length) continue;
    if (best !== undefined && prefix.length <= best.prefix.length) continue;

    best = { prefix, suffix, targets };
  }

  if (best === undefined) return undefined;

  const wildcard = specifier.slice(
    best.prefix.length,
    specifier.length - best.suffix.length,
  );

  for (const target of best.targets) {
    const substituted = target.includes("*") ? target.replace("*", wildcard) : target;
    const absolute = posix.join(toPosix(tsconfig.baseUrl), substituted);
    const relative = posix.relative(toPosix(input.root), absolute);
    // A `paths` target pointing outside the project (into node_modules, say) is
    // a package reference, not a first-party file.
    if (relative.startsWith("..")) continue;

    const resolved = probe(relative, input.files);
    if (resolved !== undefined) return { kind: "file", target: resolved };
  }

  return unresolvable(
    specifier,
    `\`${specifier}\` matches the \`${best.prefix}*\` path alias but no file was found for it.`,
  );
}

/**
 * Maps `@scope/pkg` and `@scope/pkg/sub` onto files inside a workspace package.
 *
 * Longest package name wins so that `@fixture/core-extras` is not swallowed by
 * a `@fixture/core` prefix match.
 */
function resolveWorkspace(
  specifier: string,
  input: ResolverInput,
): ResolutionResult | undefined {
  let match: WorkspacePackage | undefined;
  let subpath = "";

  for (const pkg of input.workspaces) {
    if (specifier !== pkg.name && !specifier.startsWith(`${pkg.name}/`)) continue;
    if (match !== undefined && pkg.name.length <= match.name.length) continue;
    match = pkg;
    subpath = specifier.slice(pkg.name.length).replace(/^\//, "");
  }

  if (match === undefined) return undefined;

  if (subpath === "") {
    if (match.entry !== undefined) return { kind: "file", target: match.entry };
    return {
      kind: "unresolved",
      why: `Workspace package \`${match.name}\` has no resolvable entry point.`,
    };
  }

  const resolved = probe(posix.join(match.dir, subpath), input.files);
  if (resolved !== undefined) return { kind: "file", target: resolved };

  // `exports` subpath maps are not modelled; src/ is the overwhelmingly common
  // layout and guessing further would produce confidently wrong edges.
  const viaSrc = probe(posix.join(match.dir, "src", subpath), input.files);
  if (viaSrc !== undefined) return { kind: "file", target: viaSrc };

  return unresolvable(
    specifier,
    `\`${specifier}\` names workspace package \`${match.name}\` but the subpath was not found.`,
  );
}

/**
 * Finds the node id for a root-relative path that may be missing an extension,
 * may name its compiled output, or may be a directory with an index file.
 */
export function probe(
  candidate: string,
  files: ReadonlySet<string>,
): string | undefined {
  const normalised = posix.normalize(toPosix(candidate)).replace(/^\.\//, "");
  if (normalised.startsWith("..")) return undefined;

  if (files.has(normalised)) return normalised;

  const dot = normalised.lastIndexOf(".");
  const slash = normalised.lastIndexOf("/");
  const extension = dot > slash ? normalised.slice(dot) : "";

  const sources = OUTPUT_TO_SOURCE[extension];
  if (sources !== undefined) {
    const stem = normalised.slice(0, dot);
    for (const source of sources) {
      if (files.has(stem + source)) return stem + source;
    }
  }

  for (const source of EXTENSION_CANDIDATES) {
    if (files.has(normalised + source)) return normalised + source;
  }

  for (const basename of INDEX_BASENAMES) {
    for (const source of EXTENSION_CANDIDATES) {
      const indexed = posix.join(normalised, basename + source);
      if (files.has(indexed)) return indexed;
    }
  }

  return undefined;
}
