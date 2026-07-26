import { dirname, isAbsolute, resolve } from "node:path";
import ts from "typescript";
import type { TsconfigInfo } from "../context.js";
import { pathExists } from "./fs.js";

const CANDIDATES = ["tsconfig.json", "jsconfig.json"];

/**
 * Loads the project's tsconfig for the sake of `baseUrl` and `paths` only.
 *
 * Uses TypeScript's own config reader rather than `JSON.parse`, because
 * tsconfig is not JSON — it allows comments and trailing commas — and because
 * `extends` chains are extremely common in real repos and resolving them by
 * hand is a bug farm.
 *
 * The `readDirectory` host hook is stubbed to return nothing on purpose.
 * `getParsedCommandLineOfConfigFile` would otherwise expand every `include`
 * glob, walking the entire source tree to build a file list we do not want and
 * do not use.
 */
export async function loadTsconfig(root: string): Promise<TsconfigInfo | undefined> {
  const configPath = await findConfig(root);
  if (configPath === undefined) return undefined;

  const host: ts.ParseConfigFileHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    readDirectory: () => [],
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    getCurrentDirectory: () => root,
    onUnRecoverableConfigFileDiagnostic: () => {},
  };

  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, host);
  if (parsed === undefined) return undefined;

  const options = parsed.options;
  const paths = options.paths ?? {};

  return {
    path: configPath,
    baseUrl: resolvePathsBase(configPath, options),
    paths: Object.fromEntries(
      Object.entries(paths).map(([key, value]) => [key, [...(value ?? [])]]),
    ),
  };
}

/**
 * Where `paths` entries are rooted.
 *
 * With `baseUrl` set, TypeScript resolves them against it. Without one — legal
 * since TS 4.4 and increasingly the norm in `moduleResolution: bundler` projects
 * — they resolve against the directory of the config file that declared them,
 * which TypeScript records as the internal `pathsBasePath`.
 */
function resolvePathsBase(configPath: string, options: ts.CompilerOptions): string {
  if (options.baseUrl !== undefined) {
    return isAbsolute(options.baseUrl)
      ? options.baseUrl
      : resolve(dirname(configPath), options.baseUrl);
  }

  const pathsBasePath = (options as { pathsBasePath?: string }).pathsBasePath;
  if (typeof pathsBasePath === "string") return pathsBasePath;

  return dirname(configPath);
}

async function findConfig(root: string): Promise<string | undefined> {
  for (const candidate of CANDIDATES) {
    const path = resolve(root, candidate);
    if (await pathExists(path)) return path;
  }
  return undefined;
}
