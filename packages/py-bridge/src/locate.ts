import { access, constants } from "node:fs/promises";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Interpreters to try, best first.
 *
 * A project-local virtual environment comes before anything on `PATH`, because
 * a developer who created one did so precisely so that their project's packages
 * are found — and `networkx` installed into `.venv` is invisible to the system
 * `python3`. `VIBESPECTOR_PYTHON` overrides everything, for the pyenv/conda/uv
 * layouts nobody can enumerate.
 */
const VENV_RELATIVE = [
  ".venv/bin/python3",
  ".venv/bin/python",
  "venv/bin/python3",
  "venv/bin/python",
  // Windows venvs put the interpreter somewhere else entirely.
  ".venv/Scripts/python.exe",
  "venv/Scripts/python.exe",
] as const;

const ON_PATH = ["python3", "python"] as const;

export interface PythonLocation {
  /** Executable to spawn. */
  command: string;
  /** How it was found, for `doctor` to print. */
  source: "VIBESPECTOR_PYTHON" | "virtualenv" | "PATH";
}

/**
 * Finds an interpreter without running one.
 *
 * Deliberately does not execute anything: `doctor` and the deep stage both want
 * to know whether there is a candidate before paying for a subprocess, and
 * "found an interpreter" and "the sidecar works" are separate questions with
 * separate failure modes.
 */
export async function locatePython(projectRoot: string): Promise<PythonLocation | undefined> {
  const override = process.env["VIBESPECTOR_PYTHON"];
  if (override !== undefined && override !== "") {
    return { command: override, source: "VIBESPECTOR_PYTHON" };
  }

  const active = process.env["VIRTUAL_ENV"];
  if (active !== undefined && active !== "") {
    for (const candidate of ["bin/python3", "bin/python", "Scripts/python.exe"]) {
      const path = resolve(active, candidate);
      if (await isExecutable(path)) return { command: path, source: "virtualenv" };
    }
  }

  for (const candidate of VENV_RELATIVE) {
    const path = resolve(projectRoot, candidate);
    if (await isExecutable(path)) return { command: path, source: "virtualenv" };
  }

  for (const candidate of ON_PATH) {
    const found = await onPath(candidate);
    if (found !== undefined) return { command: found, source: "PATH" };
  }

  return undefined;
}

/**
 * The directory holding the `vibespector_deep` package.
 *
 * Two layouts have to work. In the workspace the Python source lives at the
 * repository root, per the layout in PLAN §3; in a published tarball it has to
 * be inside this package, because npm cannot include files from outside it.
 * Both are probed rather than one being computed, so a build step that copies
 * `py/` into the package is enough to make publishing work without this file
 * changing.
 *
 * This is the same unresolved packaging question PLAN §4 records against the UI
 * for M9, and it gets the same answer at the same time.
 */
export async function locateSidecar(): Promise<string | undefined> {
  const here = dirname(fileURLToPath(import.meta.url));

  const candidates = [
    // Published layout: `packages/py-bridge/py/`, next to `dist/`.
    resolve(here, "../py"),
    resolve(here, "../../py"),
  ];

  // Workspace layout: walk up to the repository root's `py/`.
  let current = here;
  for (let depth = 0; depth < 8; depth += 1) {
    candidates.push(resolve(current, "py"));
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }

  for (const candidate of candidates) {
    if (await exists(join(candidate, "vibespector_deep", "__main__.py"))) {
      return candidate;
    }
  }

  return undefined;
}

async function onPath(command: string): Promise<string | undefined> {
  const paths = (process.env["PATH"] ?? "").split(delimiter).filter(Boolean);
  const suffixes = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];

  for (const directory of paths) {
    for (const suffix of suffixes) {
      const candidate = join(directory, command + suffix);
      if (await isExecutable(candidate)) return candidate;
    }
  }

  return undefined;
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
