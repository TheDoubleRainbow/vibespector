import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { findProjectRoot } from "@vibespector/core";
import { probeSidecar } from "@vibespector/py-bridge";
import { SNAPSHOT_VERSION } from "@vibespector/schema";
import { uiDistDir } from "@vibespector/ui";
import { info, pc } from "../term/ui.js";

interface Check {
  label: string;
  ok: boolean;
  detail: string;
  /** A failed check that does not stop the tool working. */
  advisory?: boolean;
}

/**
 * Reports what the tool can and cannot do in this environment.
 *
 * Exists because most support questions about a static analyzer are really
 * questions about its inputs — a missing tsconfig, a project root that is not
 * where you thought, a sidecar that was never installed. Printing all of that
 * at once is faster than guessing at it one round trip at a time.
 */
export async function runDoctor(dir: string): Promise<number> {
  const root = await findProjectRoot(dir);
  const checks: Check[] = [];

  const node = process.versions.node;
  const major = Number.parseInt(node.split(".")[0] ?? "0", 10);
  checks.push({
    label: "node",
    ok: major >= 20,
    detail: major >= 20 ? `v${node}` : `v${node} — vibespector needs ≥ 20.11`,
  });

  checks.push({
    label: "project root",
    ok: true,
    detail: root,
  });

  const hasManifest = await exists(resolve(root, "package.json"));
  checks.push({
    label: "package.json",
    ok: hasManifest,
    detail: hasManifest ? "found" : "not found — framework detection will be blind",
    advisory: true,
  });

  const tsconfig =
    (await exists(resolve(root, "tsconfig.json"))) ||
    (await exists(resolve(root, "jsconfig.json")));
  checks.push({
    label: "tsconfig",
    ok: tsconfig,
    detail: tsconfig
      ? "found — path aliases will resolve"
      : "not found — `@/...` style imports will be reported as unresolved",
    advisory: true,
  });

  const git = await exists(resolve(root, ".git"));
  checks.push({
    label: "git",
    ok: git,
    detail: git ? "repository found" : "not a repository — diff mode unavailable",
    advisory: true,
  });

  const ui = await exists(resolve(uiDistDir, "index.html"));
  checks.push({
    label: "ui bundle",
    ok: ui,
    detail: ui ? uiDistDir : `missing at ${uiDistDir} — run \`pnpm build\``,
  });

  // Asks the sidecar itself rather than guessing from a file on disk. "python
  // exists" and "deep analysis works" are different questions — a python with
  // no networkx passes the first and fails the second — and the whole point of
  // `doctor` is to report the one the user will actually hit.
  const sidecar = await probeSidecar({ cwd: root, timeoutMs: 10_000 });
  checks.push({
    label: "python sidecar",
    ok: sidecar.ok,
    detail: sidecar.ok
      ? `python ${sidecar.python} · networkx ${sidecar.networkx} (${sidecar.location.source}) — \`--deep\` available`
      : `${sidecar.message} — \`--deep\` unavailable, the JavaScript metrics still run`,
    advisory: true,
  });

  info("");
  for (const check of checks) {
    const mark = check.ok
      ? pc.green("✓")
      : check.advisory
        ? pc.yellow("!")
        : pc.red("✗");
    info(`  ${mark} ${check.label.padEnd(16)} ${pc.dim(check.detail)}`);
  }
  info("");
  info(pc.dim(`  snapshot format v${SNAPSHOT_VERSION}`));
  info("");

  return checks.some((check) => !check.ok && check.advisory !== true) ? 1 : 0;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
