import { createRequire } from "node:module";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { toPosix } from "@vibespector/schema";
import type { AnalysisContext } from "../context.js";
import { readJsonFile } from "./fs.js";

export interface UnusedExport {
  /** Node id of the file declaring or re-exporting the symbol. */
  path: string;
  symbol: string;
  /** True when the export is a type or interface, which is a softer finding. */
  isType: boolean;
}

export interface KnipFindings {
  /** Node ids of files nothing imports. */
  unusedFiles: string[];
  unusedExports: UnusedExport[];
  /** Package names declared in a manifest and imported by nothing. */
  unusedDependencies: string[];
}

export type KnipOutcome =
  | { ok: true; findings: KnipFindings; version: string | undefined; warnings: string[] }
  | { ok: false; message: string };

/**
 * Runs knip in-process and translates its findings into node ids.
 *
 * In-process rather than as a subprocess because knip's own CLI writes a report
 * for humans, and parsing that back would be both fragile and slower than
 * calling the function that produced it.
 *
 * Nothing here throws. A project whose dependencies were never installed, an
 * exotic config, a plugin that cannot load — all of it has to degrade to a
 * skipped stage. The module graph is worth looking at without a dead-code
 * report; it is not worth losing to one.
 */
export async function runKnip(ctx: AnalysisContext): Promise<KnipOutcome> {
  let knip: KnipModule;
  try {
    knip = await loadKnip();
  } catch (error) {
    return { ok: false, message: describe(error) };
  }

  const captured = captureConsoleErrors();
  try {
    const options = await knip.createOptions({
      cwd: ctx.root,
      // Our own walk already applies the project's ignore rules, and knip
      // reading .gitignore as well would silently drop generated-but-committed
      // code from the report without saying so.
      gitignore: false,
      // Without this, a symbol re-exported by a barrel that nothing imports is
      // invisible — and the barrel case is the single most valuable thing
      // symbol-level dead-code analysis finds.
      isIncludeEntryExports: true,
    });

    const { issues } = await knip.main(options);

    return {
      ok: true,
      findings: translate(ctx.root, issues),
      version: await knipVersion(),
      warnings: captured.messages(),
    };
  } catch (error) {
    return { ok: false, message: describe(error) };
  } finally {
    captured.restore();
  }
}

/** One finding, as knip records it inside every bucket. */
interface KnipEntry {
  /** Absolute path. The bucket's *key* is project-relative — see {@link toNodeId}. */
  filePath?: string;
  symbol?: string;
}

/**
 * The shape of knip's issue report that this module reads.
 *
 * Every bucket is `{ [relativeFile]: { [symbolKey]: entry } }`, including
 * `files` — where the inner key repeats the path rather than naming a symbol.
 */
type KnipBucket = Record<string, Record<string, KnipEntry>>;

interface KnipIssues {
  files?: KnipBucket;
  exports?: KnipBucket;
  types?: KnipBucket;
  nsExports?: KnipBucket;
  nsTypes?: KnipBucket;
  dependencies?: KnipBucket;
  devDependencies?: KnipBucket;
}

function translate(root: string, issues: KnipIssues): KnipFindings {
  const unusedFiles = new Set<string>();
  for (const [key, entries] of Object.entries(issues.files ?? {})) {
    for (const entry of Object.values(entries)) {
      unusedFiles.add(toNodeId(root, entry.filePath ?? key));
    }
  }

  const unusedExports: UnusedExport[] = [];
  const seen = new Set<string>();

  const collect = (bucket: KnipBucket | undefined, isType: boolean): void => {
    for (const [key, entries] of Object.entries(bucket ?? {})) {
      for (const [name, entry] of Object.entries(entries)) {
        const symbol = entry.symbol ?? name;
        const path = toNodeId(root, entry.filePath ?? key);
        const id = `${path}#${symbol}`;
        if (seen.has(id)) continue;
        seen.add(id);
        unusedExports.push({ path, symbol, isType });
      }
    }
  };

  collect(issues.exports, false);
  collect(issues.nsExports, false);
  // Types are collected after values so that a symbol appearing in both buckets
  // keeps the harder verdict rather than being demoted to `info`.
  collect(issues.types, true);
  collect(issues.nsTypes, true);

  unusedExports.sort(
    (a, b) => a.path.localeCompare(b.path) || a.symbol.localeCompare(b.symbol),
  );

  const unusedDependencies = new Set<string>();
  for (const bucket of [issues.dependencies, issues.devDependencies]) {
    for (const entries of Object.values(bucket ?? {})) {
      for (const [name, entry] of Object.entries(entries)) {
        unusedDependencies.add(entry.symbol ?? name);
      }
    }
  }

  return {
    unusedFiles: [...unusedFiles].sort(),
    unusedExports,
    unusedDependencies: [...unusedDependencies].sort(),
  };
}

/**
 * knip's paths → node ids.
 *
 * Both forms have to be handled. The bucket keys are already project-relative,
 * while each entry's `filePath` is absolute, and running `relative()` over a
 * path that is already relative resolves it against `process.cwd()` — which
 * silently produces a node id matching nothing, so every finding disappears
 * instead of failing loudly.
 */
export function toNodeId(root: string, path: string): string {
  return isAbsolute(path) ? toPosix(relative(root, path)) : toPosix(path);
}

interface KnipModule {
  main: (options: unknown) => Promise<{ issues: KnipIssues }>;
  createOptions: (options: Record<string, unknown>) => Promise<unknown>;
}

/**
 * Loads knip's programmatic API, including the part it does not export.
 *
 * `main` takes fully-resolved options, and the `createOptions` that produces
 * them is not in knip's `exports` map — so it is imported by file URL, found by
 * walking from knip's own resolved entry. Bare-specifier resolution would be
 * refused by the exports map; a direct file URL is not subject to it.
 *
 * Pinned by a caret range in `package.json`, so the shape this depends on is
 * checked at install time rather than discovered at scan time. If a future knip
 * moves the file, this throws and the stage skips with the reason — which is
 * the same graceful path as knip failing for any other reason.
 */
async function loadKnip(): Promise<KnipModule> {
  const knip = (await import("knip")) as unknown as Pick<KnipModule, "main">;

  const require = createRequire(import.meta.url);
  const entry = require.resolve("knip");
  const url = pathToFileURL(resolve(dirname(entry), "util", "create-options.js"));

  const module = (await import(url.href)) as unknown as Pick<
    KnipModule,
    "createOptions"
  >;

  if (typeof module.createOptions !== "function") {
    throw new Error("knip's createOptions is not where this build expects it.");
  }

  return { main: knip.main, createOptions: module.createOptions };
}

/**
 * Silences knip's own console output for the duration of the run.
 *
 * knip logs plugin failures with `console.error`, which is correct for its CLI
 * and wrong in the middle of ours — a scan should not interleave a stranger's
 * error format with the spinner. The messages are kept rather than dropped, so
 * a stage that produced fewer findings than expected can say why.
 */
function captureConsoleErrors(): { messages: () => string[]; restore: () => void } {
  const original = console.error;
  const messages: string[] = [];

  console.error = (...args: unknown[]): void => {
    messages.push(args.map((arg) => String(arg)).join(" "));
  };

  return {
    messages: () => [...messages],
    restore: () => {
      console.error = original;
    },
  };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** knip's version, for the `engines` map. Same walk `02-graph` does for skott. */
async function knipVersion(): Promise<string | undefined> {
  try {
    const require = createRequire(import.meta.url);
    let dir = dirname(require.resolve("knip"));

    for (;;) {
      const manifest = await readJsonFile<{ name?: string; version?: string }>(
        resolve(dir, "package.json"),
      );
      if (manifest?.name === "knip") return manifest.version;

      const parent = dirname(dir);
      if (parent === dir) return undefined;
      dir = parent;
    }
  } catch {
    return undefined;
  }
}
