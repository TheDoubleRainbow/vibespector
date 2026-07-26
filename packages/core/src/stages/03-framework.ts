import type { GraphNode } from "@vibespector/schema";
import {
  classifyWith,
  collectEntryPoints,
  collectIgnores,
  collectImpliedDependencies,
  detectAdapters,
  enrichWith,
} from "../adapters/registry.js";
import type { FileRef } from "../adapters/types.js";
import type { AnalysisContext } from "../context.js";
import type { Stage, StageOutcome } from "../pipeline.js";
import { SourceIndex } from "../util/sources.js";

/**
 * Turns a bag of modules into a picture of an application.
 *
 * Everything framework-specific in the pipeline happens here and in the
 * adapters it calls. `02-graph` deliberately leaves `kind` and `runtime`
 * `unknown` so there is exactly one place those fields are decided — two
 * sources of truth for "what is this file" is how a graph ends up disagreeing
 * with its own legend.
 *
 * The order inside the stage matters:
 *
 * 1. **Detect**, so the chain is known before anything asks it a question.
 * 2. **Entry points**, because `refine` needs them — a React SPA's runtime
 *    propagation starts from the file `index.html` names.
 * 3. **Classify and enrich** per file.
 * 4. **Refine** across the whole graph, for the facts no single file holds:
 *    which modules run on the client, and which import edges are really RPC.
 *
 * Classification comes before refinement because `runtime` propagation reads
 * `kind` — a config file is a server root — while nothing in classification
 * reads `runtime`.
 */
export const frameworkStage: Stage = {
  id: "03-framework",

  async run(ctx: AnalysisContext): Promise<StageOutcome> {
    if (ctx.nodes.size === 0) {
      return { skipped: true, note: "No modules to classify." };
    }

    const sources = new SourceIndex(ctx.root);
    ctx.sources = sources;

    const { adapters, frameworks } = await detectAdapters(ctx);
    ctx.adapters = adapters;
    ctx.frameworks = frameworks;

    ctx.entryPoints = await collectEntryPoints(adapters, ctx);
    ctx.deadCodeIgnores = await collectIgnores(adapters, ctx);
    ctx.impliedDependencies = collectImpliedDependencies(adapters, ctx);

    for (const node of ctx.nodes.values()) {
      const file: FileRef = {
        id: node.id,
        name: node.name,
        folder: node.folder,
        ext: node.ext,
        node,
      };

      const { kind, classifiedBy } = classifyWith(adapters, file, sources);
      node.kind = kind;
      node.classifiedBy = classifiedBy;

      applyEnrichment(node, enrichWith(adapters, file, sources));

      const entry = ctx.entryPoints.get(node.id);
      if (entry !== undefined) node.entryPoint = entry;
    }

    for (const adapter of adapters) {
      adapter.refine?.(ctx, sources);
    }

    return { note: note(ctx) };
  },
};

/**
 * Merges adapter metadata onto a node without letting it rewrite identity.
 *
 * `id`, `path` and the rest of the node's identity are facts about the file
 * system that an adapter has no business changing, and a typo in an adapter
 * that renamed a node would detach it from every edge pointing at it.
 */
function applyEnrichment(node: GraphNode, extra: Partial<GraphNode>): void {
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) continue;
    if (PROTECTED_FIELDS.has(key)) continue;
    (node as unknown as Record<string, unknown>)[key] = value;
  }
}

const PROTECTED_FIELDS = new Set(["id", "path", "name", "folder", "ext", "classifiedBy"]);

function note(ctx: AnalysisContext): string {
  const parts: string[] = [];

  parts.push(
    ctx.frameworks.length === 0
      ? "no framework detected"
      : ctx.frameworks
          .map((framework) => `${framework.id} (${framework.confidence.toFixed(2)})`)
          .join(" + "),
  );

  parts.push(`${ctx.entryPoints.size} entry points`);

  const runtimes = new Map<string, number>();
  for (const node of ctx.nodes.values()) {
    runtimes.set(node.runtime, (runtimes.get(node.runtime) ?? 0) + 1);
  }
  const split = [...runtimes.entries()]
    .filter(([runtime]) => runtime !== "unknown")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([runtime, count]) => `${count} ${runtime}`);
  if (split.length > 0) parts.push(split.join(", "));

  return parts.join(", ");
}
