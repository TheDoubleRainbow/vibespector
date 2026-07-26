import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Issue, Snapshot } from "@vibespector/schema";
import { analyze } from "./index.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function analyzeFixture(fixture: string): Promise<Snapshot> {
  return analyze({ cwd: resolve(repoRoot, "fixtures", fixture) });
}

const next = analyzeFixture("next-app-router");
const react = analyzeFixture("react-vite-spa");
const monorepo = analyzeFixture("messy-monorepo");

/** Anything that would tell a user to delete the named file or package. */
function accusations(snapshot: Snapshot): Issue[] {
  return snapshot.issues.filter(
    (issue) =>
      issue.type === "unused-file" ||
      issue.type === "unused-dependency" ||
      (issue.type === "unused-export" && issue.severity === "warning"),
  );
}

function accuses(snapshot: Snapshot, subject: string): boolean {
  return accusations(snapshot).some(
    (issue) => issue.nodes.includes(subject) || issue.symbols.includes(subject),
  );
}

/**
 * The `mustNotFlag` lists, asserted one by one.
 *
 * Every case here is something a naive analyzer reports as dead when it is
 * load-bearing, and the failure mode is always the same: the tool tells you to
 * delete your application. A dead-code report only has to cry wolf once to be
 * worth less than nothing, so these are the assertions that decide whether the
 * feature should ship at all — separated from the general fixture suite so a
 * failure here reads as what it is.
 */
describe("mustNotFlag — next-app-router", () => {
  it("never flags a file Next loads by convention", async () => {
    const snapshot = await next;

    for (const convention of [
      "src/app/layout.tsx",
      "src/app/page.tsx",
      "src/app/dashboard/page.tsx",
      "src/app/dashboard/loading.tsx",
      "src/app/api/health/route.ts",
      "src/middleware.ts",
      "next.config.mjs",
    ]) {
      expect(accuses(snapshot, convention), convention).toBe(false);
    }
  });

  it("never flags a component only reachable through `await import()`", async () => {
    // A reachability pass that ignores dynamic imports calls this dead. It is
    // the code-splitting boundary, not the end of the graph.
    expect(accuses(await next, "src/components/HeavyChart.tsx")).toBe(false);
  });

  it("never flags react-dom, which Next imports on your behalf", async () => {
    // Declared, required, and named in no `import` statement anywhere. This is
    // what `impliedDependencies` on the adapter exists for.
    expect(accuses(await next, "react-dom")).toBe(false);
  });

  it("never flags a cyclic module as dead", async () => {
    // Cycle detection must not imply deadness, and reachability must not be
    // confused by the back edge.
    const snapshot = await next;
    expect(accuses(snapshot, "src/lib/cycle-a.ts")).toBe(false);
    expect(accuses(snapshot, "src/lib/cycle-b.ts")).toBe(false);

    // Still reported as a cycle — that finding is real, it is just not deadness.
    expect(snapshot.issues.some((issue) => issue.type === "cycle")).toBe(true);
  });

  it("does flag the file that genuinely is dead", async () => {
    // The other half of the contract. A report that flags nothing is as
    // useless as one that flags everything, and much easier to ship by mistake.
    expect(accuses(await next, "src/components/Orphan.tsx")).toBe(true);
  });
});

describe("mustNotFlag — react-vite-spa", () => {
  it("never flags the entry point named only by index.html", async () => {
    // Zero importers; its one reference is a `<script src>` outside the module
    // graph. The plain-Vite equivalent of Next's convention files.
    expect(accuses(await react, "src/main.tsx")).toBe(false);
  });

  it("never flags react-dom, which is imported by a subpath", async () => {
    // `react-dom/client`. Dependency matching has to normalise subpaths back to
    // the package name.
    expect(accuses(await react, "react-dom")).toBe(false);
  });

  it("does flag the component left behind by a refactor", async () => {
    expect(accuses(await react, "src/components/Legacy.tsx")).toBe(true);
  });
});

describe("mustNotFlag — messy-monorepo", () => {
  it("never flags a file the barrel imports as an unused *file*", async () => {
    // File-level and symbol-level deadness genuinely disagree here. The barrel
    // imports `Unused.ts`, so the file is reachable; the symbol it exports is
    // not, and the symbol level is the useful finding.
    const snapshot = await monorepo;

    expect(
      snapshot.issues.some(
        (issue) =>
          issue.type === "unused-file" && issue.nodes.includes("packages/ui/src/Unused.ts"),
      ),
    ).toBe(false);

    expect(
      snapshot.issues.some(
        (issue) =>
          issue.type === "unused-export" &&
          issue.nodes.includes("packages/ui/src/Unused.ts") &&
          issue.symbols.includes("renderBadge"),
      ),
    ).toBe(true);
  });

  it("never flags a workspace package as an unused dependency", async () => {
    // `@fixture/core` and `@fixture/ui` are files inside the repo, not packages
    // on npm. Resolving `workspace:*` is what makes a monorepo graph a graph.
    const snapshot = await monorepo;
    expect(accuses(snapshot, "@fixture/core")).toBe(false);
    expect(accuses(snapshot, "@fixture/ui")).toBe(false);
  });

  it("never flags a package's own declared entry point", async () => {
    for (const entry of [
      "apps/web/src/main.ts",
      "packages/ui/src/index.ts",
      "packages/core/src/index.ts",
    ]) {
      expect(
        (await monorepo).issues.some(
          (issue) => issue.type === "unused-file" && issue.nodes.includes(entry),
        ),
        entry,
      ).toBe(false);
    }
  });

  it("reports a dead re-export separately from its live declaration", async () => {
    // `auditTrail` is imported directly by `user.ts`, so the declaration lives;
    // the core barrel re-exports it to nobody, so that line is dead. Two lines
    // to delete, and only one of them.
    const snapshot = await monorepo;

    expect(
      accusations(snapshot).some(
        (issue) =>
          issue.nodes.includes("packages/core/src/index.ts") &&
          issue.symbols.includes("auditTrail"),
      ),
    ).toBe(true);

    expect(
      accusations(snapshot).some(
        (issue) =>
          issue.nodes.includes("packages/core/src/audit.ts") &&
          issue.symbols.includes("auditTrail"),
      ),
    ).toBe(false);
  });
});

describe("unused type exports", () => {
  it("are demoted to info rather than reported like a dead function", async () => {
    // PLAN §8's open question, settled: a type exported beside the component it
    // describes is idiomatic public API. Flagging it like dead code is noise;
    // dropping it entirely hides something occasionally worth knowing.
    const snapshot = await next;
    const finding = snapshot.issues.find(
      (issue) => issue.type === "unused-export" && issue.symbols.includes("UserRole"),
    );

    expect(finding?.severity).toBe("info");
    expect(finding?.confidence).toBeLessThan(0.8);
  });

  it("leaves a type co-located with a used component alone entirely", async () => {
    // `ButtonProps` and `CardProps` describe components that are very much in
    // use. Nothing imports the types by name, and nothing should say so.
    const snapshot = await next;
    for (const symbol of ["ButtonProps", "CardProps"]) {
      expect(
        snapshot.issues.some((issue) => issue.symbols.includes(symbol)),
        symbol,
      ).toBe(false);
    }
  });
});
