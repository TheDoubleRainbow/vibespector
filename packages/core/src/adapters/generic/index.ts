import type { SourceFile } from "ts-morph";
import type { GraphNode, NodeKind } from "@vibespector/schema";
import type { AnalysisContext } from "../../context.js";
import { classifyByConvention } from "../conventions.js";
import type { EntryPointRule, FileRef, FrameworkAdapter, IgnoreRule } from "../types.js";

/**
 * The adapter that runs on every project, framework or not.
 *
 * It is last in the chain and it always answers, which is what lets every other
 * adapter say "no opinion" freely. Its confidence is `0` on purpose: it is not a
 * framework, and a project that matches nothing must report an empty
 * `frameworks` list rather than claiming to be a "generic" one.
 *
 * What it knows is exactly what is true without a framework: a package's
 * declared entry point is alive, test and config files are what their names say,
 * and everything else is a module of code — `util`, which is the honest answer
 * when nobody can say more. Guessing `component` from a capital letter, or
 * `server` from the project being Node-shaped, would be inventing information,
 * and the whole value of this tool is that what it draws can be trusted.
 */
export const genericAdapter: FrameworkAdapter = {
  id: "generic",

  detect(): Promise<number> {
    return Promise.resolve(0);
  },

  /**
   * Each workspace package's declared entry file.
   *
   * A package's `exports`/`main` is a promise to the outside world: something
   * off the graph imports it, so nothing reachable from it is dead. In a
   * monorepo this is the only reachability root that exists, and without it
   * every package that nothing else in the repo imports reads as entirely dead
   * code.
   */
  entryPoints(ctx: AnalysisContext): Promise<EntryPointRule[]> {
    const rules: EntryPointRule[] = [];
    for (const pkg of ctx.workspaces) {
      if (pkg.entry === undefined) continue;
      rules.push({
        path: pkg.entry,
        reason: `package.json ${pkg.entryField ?? "main"} of ${pkg.name}`,
      });
    }
    return Promise.resolve(rules);
  },

  deadCodeIgnores(): Promise<IgnoreRule[]> {
    return Promise.resolve([]);
  },

  classify(file: FileRef, sf: SourceFile | undefined): NodeKind {
    return classifyByConvention(file, sf) ?? "util";
  },

  enrich(): Partial<GraphNode> {
    return {};
  },
};
