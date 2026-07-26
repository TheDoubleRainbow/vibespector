import { dirname, resolve } from "node:path";
import { glob } from "tinyglobby";
import { toPosix } from "@vibespector/schema";
import type { AnalysisContext, PackageJsonLike } from "../context.js";
import { MODULE_EXTENSIONS, ignoreGlobs } from "../options.js";
import type { Stage, StageOutcome } from "../pipeline.js";
import { pathExists, readJsonFile } from "../util/fs.js";
import { loadTsconfig } from "../util/tsconfig.js";
import { discoverWorkspaces } from "../util/workspaces.js";

/** Lockfile → package manager, in the order they are probed. */
const LOCKFILES: ReadonlyArray<readonly [string, string]> = [
  ["pnpm-lock.yaml", "pnpm"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"],
];

/**
 * Works out what is being analyzed, before anything tries to analyze it.
 *
 * Everything downstream depends on getting the root right: node ids are
 * relative to it, tsconfig aliases resolve against it, and workspace packages
 * are found underneath it.
 */
export const discoverStage: Stage = {
  id: "01-discover",

  async run(ctx: AnalysisContext): Promise<StageOutcome> {
    ctx.packageJson = await readJsonFile<PackageJsonLike>(
      resolve(ctx.root, "package.json"),
    );

    ctx.tsconfig = await loadTsconfig(ctx.root);

    const workspaces = await discoverWorkspaces(ctx.root, ctx.packageJson);
    ctx.workspaces = workspaces.packages;

    const packageManager = await detectPackageManager(ctx);

    ctx.project = {
      ...(ctx.packageJson?.name === undefined ? {} : { name: ctx.packageJson.name }),
      ...(ctx.packageJson?.version === undefined
        ? {}
        : { version: ctx.packageJson.version }),
      ...(packageManager === undefined ? {} : { packageManager }),
      workspaces: workspaces.globs,
    };

    ctx.files = await listSourceFiles(ctx);

    return { note: describe(ctx) };
  },
};

/**
 * Walks the project for source files.
 *
 * This list is not the node set — nodes come from skott's own walk in
 * `02-graph`. It exists because later stages (symbols, dead code, git) need to
 * reason about files skott has no opinion about, and because a divergence
 * between the two walks is a precise signal that an ignore rule is wrong.
 */
async function listSourceFiles(ctx: AnalysisContext): Promise<string[]> {
  const patterns = [`**/*{${MODULE_EXTENSIONS.join(",")}}`];
  const files = await glob(patterns, {
    cwd: ctx.root,
    absolute: false,
    dot: false,
    ignore: ignoreGlobs(ctx.options),
  });
  return files.map(toPosix).sort();
}

async function detectPackageManager(ctx: AnalysisContext): Promise<string | undefined> {
  const declared = ctx.packageJson?.packageManager;
  if (typeof declared === "string" && declared.length > 0) {
    return declared.split("@")[0];
  }
  for (const [lockfile, manager] of LOCKFILES) {
    if (await pathExists(resolve(ctx.root, lockfile))) return manager;
  }
  return undefined;
}

function describe(ctx: AnalysisContext): string {
  const parts = [`${ctx.files.length} source files`];
  if (ctx.workspaces.length > 0) {
    parts.push(`${ctx.workspaces.length} workspace packages`);
  }
  parts.push(
    ctx.tsconfig === undefined
      ? "no tsconfig"
      : `aliases from ${toPosix(ctx.tsconfig.path.slice(ctx.root.length + 1))}`,
  );
  return parts.join(", ");
}

/**
 * Finds the project root by walking up from `cwd` to the nearest `package.json`.
 *
 * Nearest rather than outermost on purpose. Running the tool inside `apps/web`
 * of a monorepo should analyze that app, not the whole repo — the outermost
 * manifest is a plausible answer to a question nobody asked.
 */
export async function findProjectRoot(cwd: string): Promise<string> {
  let current = resolve(cwd);

  for (;;) {
    if (await pathExists(resolve(current, "package.json"))) return current;
    const parent = dirname(current);
    if (parent === current) return resolve(cwd);
    current = parent;
  }
}
