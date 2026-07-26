import { posix, resolve } from "node:path";
import { glob } from "tinyglobby";
import { toPosix } from "@vibespector/schema";
import { parse as parseYaml } from "yaml";
import type { PackageJsonLike, WorkspacePackage } from "../context.js";
import { readJsonFile, readTextFile } from "./fs.js";

export interface WorkspaceDiscovery {
  /** The globs as declared, kept verbatim for `ProjectInfo.workspaces`. */
  globs: string[];
  packages: WorkspacePackage[];
}

/**
 * Finds the repository's own packages from pnpm-workspace.yaml or the npm/yarn
 * `workspaces` field.
 *
 * Both are read, not one or the other: repos migrating between package managers
 * routinely have both files present, and picking only the first found means a
 * silently incomplete graph in exactly the projects most likely to need one.
 */
export async function discoverWorkspaces(
  root: string,
  packageJson: PackageJsonLike | undefined,
): Promise<WorkspaceDiscovery> {
  const globs = [
    ...(await readPnpmWorkspaceGlobs(root)),
    ...readManifestWorkspaceGlobs(packageJson),
  ];

  const unique = [...new Set(globs)];
  if (unique.length === 0) return { globs: [], packages: [] };

  const manifests = await glob(
    unique.map((pattern) => posix.join(toPosix(pattern), "package.json")),
    {
      cwd: root,
      absolute: false,
      dot: false,
      ignore: ["**/node_modules/**"],
    },
  );

  const packages: WorkspacePackage[] = [];
  for (const manifest of manifests.sort()) {
    const id = toPosix(manifest);
    const pkg = await readJsonFile<PackageJsonLike>(resolve(root, id));
    if (pkg?.name === undefined) continue;

    const dir = posix.dirname(id);
    const declared = entrySpecifierOf(pkg);
    packages.push({
      name: pkg.name,
      dir: dir === "." ? "" : dir,
      ...(declared === undefined
        ? {}
        : { entrySpecifier: declared.specifier, entryField: declared.field }),
    });
  }

  return { globs: unique, packages };
}

/**
 * The declared entry file of a package.
 *
 * `exports` wins over `main` because it is the field bundlers actually honour;
 * only the `.` subpath is read, since anything else is a named export map and
 * belongs to specifier resolution rather than to "where does this package
 * start".
 */
function entrySpecifierOf(
  pkg: PackageJsonLike,
): { specifier: string; field: "exports" | "module" | "main" } | undefined {
  const fromExports = readDotExport(pkg.exports);
  if (fromExports !== undefined) return { specifier: fromExports, field: "exports" };
  if (typeof pkg.module === "string") return { specifier: pkg.module, field: "module" };
  if (typeof pkg.main === "string") return { specifier: pkg.main, field: "main" };
  return undefined;
}

function readDotExport(exportsField: unknown): string | undefined {
  if (typeof exportsField === "string") return exportsField;
  if (typeof exportsField !== "object" || exportsField === null) return undefined;

  const record = exportsField as Record<string, unknown>;
  // `exports: { "import": "./x.js" }` — conditions at the top level, no subpaths.
  const root = "." in record ? record["."] : record;
  if (typeof root === "string") return root;
  if (typeof root !== "object" || root === null) return undefined;

  const conditions = root as Record<string, unknown>;
  for (const condition of ["import", "module", "default", "require", "node"]) {
    const value = conditions[condition];
    if (typeof value === "string") return value;
  }
  return undefined;
}

async function readPnpmWorkspaceGlobs(root: string): Promise<string[]> {
  const text = await readTextFile(resolve(root, "pnpm-workspace.yaml"));
  if (text === undefined) return [];
  try {
    const parsed = parseYaml(text) as { packages?: unknown } | null;
    const packages = parsed?.packages;
    return Array.isArray(packages)
      ? packages.filter((entry): entry is string => typeof entry === "string")
      : [];
  } catch {
    return [];
  }
}

function readManifestWorkspaceGlobs(pkg: PackageJsonLike | undefined): string[] {
  const workspaces = pkg?.workspaces;
  if (Array.isArray(workspaces)) {
    return workspaces.filter((entry): entry is string => typeof entry === "string");
  }
  if (workspaces !== undefined && Array.isArray(workspaces.packages)) {
    return workspaces.packages.filter((entry): entry is string => typeof entry === "string");
  }
  return [];
}
