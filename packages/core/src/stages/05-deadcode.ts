import {
  createIssueId,
  type Severity,
  type SymbolInfo,
} from "@vibespector/schema";
import type { IgnoreRule } from "../adapters/types.js";
import type { AnalysisContext } from "../context.js";
import type { Stage, StageOutcome } from "../pipeline.js";
import { runKnip, type KnipFindings } from "../util/knip.js";

/**
 * What can safely be deleted.
 *
 * knip owns the analysis. It resolves exports and re-exports across a whole
 * project, understands framework plugins, and has years of false positives
 * already filed against it — reimplementing that would be reimplementing a
 * compiler badly, and this is precisely the kind of correctness work PLAN's
 * scope note says to buy rather than build.
 *
 * What this stage owns is the part knip cannot know: our adapters' entry points
 * and ignore rules, and a `reason` on every single finding. That second one is
 * not decoration. A dead-code report that cannot explain itself gets ignored
 * after the first false positive, and then the whole feature is dead weight —
 * which is why `Issue.reason` is required by the schema rather than optional.
 *
 * The stage never fails the scan. knip choking on an exotic config, or on a
 * project whose dependencies were never installed, has to degrade to "we could
 * not check this" rather than take the module graph down with it.
 */
export const deadCodeStage: Stage = {
  id: "05-deadcode",

  async run(ctx: AnalysisContext): Promise<StageOutcome> {
    if (ctx.nodes.size === 0) {
      return { skipped: true, note: "No modules to check." };
    }

    const outcome = await runKnip(ctx);
    if (!outcome.ok) {
      return { skipped: true, note: `knip could not run — ${outcome.message}` };
    }

    const ignores = new IgnoreIndex(ctx.deadCodeIgnores);
    const counts = {
      files: reportUnusedFiles(ctx, outcome.findings, ignores),
      exports: reportUnusedExports(ctx, outcome.findings, ignores),
      dependencies: reportUnusedDependencies(ctx, outcome.findings),
    };

    ctx.engines["knip"] = outcome.version ?? "unknown";

    const parts = [
      `${counts.files} unused files`,
      `${counts.exports} unused exports`,
      `${counts.dependencies} unused dependencies`,
    ];
    if (ignores.usedCount > 0) parts.push(`${ignores.usedCount} kept by adapter rules`);
    return { note: parts.join(", ") };
  },
};

/**
 * Adapter rules, indexed for lookup.
 *
 * A rule is either a node id or a posix directory prefix ending in `/`. Not a
 * glob: every rule any adapter actually needs is one file or one directory, and
 * a glob engine here would be a dependency plus a class of matching surprises
 * in exchange for expressiveness nobody used.
 */
class IgnoreIndex {
  readonly #exact = new Map<string, string>();
  readonly #prefixes: Array<{ prefix: string; reason: string }> = [];
  #used = 0;

  constructor(rules: readonly IgnoreRule[]) {
    for (const rule of rules) {
      if (rule.pattern.endsWith("/")) {
        this.#prefixes.push({ prefix: rule.pattern, reason: rule.reason });
      } else {
        this.#exact.set(rule.pattern, rule.reason);
      }
    }
  }

  /** The reason this path is protected, or `undefined` if it is not. */
  reasonFor(id: string): string | undefined {
    const exact = this.#exact.get(id);
    if (exact !== undefined) {
      this.#used += 1;
      return exact;
    }
    for (const rule of this.#prefixes) {
      if (id.startsWith(rule.prefix)) {
        this.#used += 1;
        return rule.reason;
      }
    }
    return undefined;
  }

  get usedCount(): number {
    return this.#used;
  }
}

function reportUnusedFiles(
  ctx: AnalysisContext,
  findings: KnipFindings,
  ignores: IgnoreIndex,
): number {
  let reported = 0;

  for (const id of findings.unusedFiles) {
    if (!ctx.nodes.has(id)) continue;

    // Two independent safety nets, deliberately. An entry point is a positive
    // claim by an adapter that something outside the graph loads this file;
    // an ignore rule is a flat statement that a file of this shape is never
    // dead. Either one alone would be enough in the normal case, and keeping
    // both means a graph that came out wrong for an unrelated reason cannot
    // turn into advice to delete someone's application.
    const entry = ctx.entryPoints.get(id);
    if (entry !== undefined) continue;
    if (ignores.reasonFor(id) !== undefined) continue;

    ctx.issues.push({
      id: createIssueId("unused-file", [id]),
      type: "unused-file",
      severity: "warning",
      message: `${id} is never imported and matches no framework convention.`,
      nodes: [id],
      symbols: [],
      detectedBy: "knip",
      reason:
        "No module in the project imports it, no package entry point reaches " +
        "it, and no framework adapter claims it is loaded by convention.",
      confidence: 0.95,
    });
    reported += 1;
  }

  return reported;
}

/**
 * Exports nothing imports.
 *
 * The most valuable of the three findings and the one with the most nuance.
 * A barrel file is the case that makes it worth having: `Unused.ts` is imported
 * *by the barrel*, so file-level reachability keeps it forever, while the
 * symbol it exports is reachable by nobody. File-level and symbol-level
 * deadness genuinely disagree there, and the symbol level is the useful one.
 *
 * Type-only exports are reported at `info` rather than `warning`. This settles
 * the open question PLAN §8 carried from the fixtures: `UserRole` and friends
 * are deliberately absent from the oracles' `unusedExports` because an exported
 * type sitting beside a used component is idiomatic public API, and flagging it
 * like a dead function produces more noise than value. Suppressing them
 * entirely would hide something occasionally worth knowing, so they are
 * demoted rather than dropped — visible if you look, never in the way.
 */
function reportUnusedExports(
  ctx: AnalysisContext,
  findings: KnipFindings,
  ignores: IgnoreIndex,
): number {
  let reported = 0;

  for (const finding of findings.unusedExports) {
    const node = ctx.nodes.get(finding.path);
    if (node === undefined) continue;

    const ignored = ignores.reasonFor(finding.path);
    if (ignored !== undefined) continue;

    markUnused(node.symbols, finding.symbol);

    const severity: Severity = finding.isType ? "info" : "warning";
    ctx.issues.push({
      id: createIssueId("unused-export", [finding.path, finding.symbol]),
      type: "unused-export",
      severity,
      message: finding.isType
        ? `${finding.path} exports the type \`${finding.symbol}\`, which nothing imports.`
        : `${finding.path} exports \`${finding.symbol}\`, which nothing imports.`,
      nodes: [finding.path],
      symbols: [finding.symbol],
      detectedBy: "knip",
      reason: finding.isType
        ? "No module imports this type. Reported as information rather than a " +
          "warning: a type exported beside the component it describes is " +
          "idiomatic public API, and deleting it is rarely the right call."
        : "No module in the project imports this symbol. The file itself may " +
          "still be very much alive — a barrel re-exporting a dead symbol is " +
          "reachable while the symbol is not, and both lines need deleting.",
      confidence: finding.isType ? 0.6 : 0.9,
    });
    reported += 1;
  }

  return reported;
}

/**
 * Declared dependencies nothing imports.
 *
 * Minus each adapter's implied list, which is the difference between a useful
 * finding and the report's first false positive. `react-dom` in a Next project
 * appears in no `import` statement anywhere and is absolutely required; telling
 * someone to uninstall it is how a tool loses its reader's trust in the first
 * ten seconds.
 */
function reportUnusedDependencies(ctx: AnalysisContext, findings: KnipFindings): number {
  let reported = 0;

  for (const name of findings.unusedDependencies) {
    if (ctx.impliedDependencies.has(name)) continue;

    ctx.issues.push({
      id: createIssueId("unused-dependency", [name]),
      type: "unused-dependency",
      severity: "warning",
      message: `\`${name}\` is declared in package.json but never imported.`,
      nodes: [],
      symbols: [name],
      detectedBy: "knip",
      reason:
        "No source file imports this package, and no detected framework lists " +
        "it as a runtime dependency it loads itself.",
      confidence: 0.85,
    });
    reported += 1;
  }

  return reported;
}

/**
 * Records the verdict on the symbol itself, not only as an issue.
 *
 * `used` stays `undefined` for everything knip did not mention, which is not
 * the same as "used" — the schema is explicit that the UI must not render an
 * unanalyzed symbol as live. Only the ones knip actually ruled on are marked.
 */
function markUnused(symbols: SymbolInfo[] | undefined, name: string): void {
  if (symbols === undefined) return;
  for (const symbol of symbols) {
    if (symbol.name === name) symbol.used = false;
  }
}
