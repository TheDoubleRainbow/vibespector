import type { DetectedFramework, GraphNode, NodeKind } from "@vibespector/schema";
import type { AnalysisContext } from "../context.js";
import { genericAdapter } from "./generic/index.js";
import { nextAdapter } from "./next/index.js";
import { reactAdapter } from "./react/index.js";
import type {
  EntryPointRule,
  FileRef,
  FrameworkAdapter,
  IgnoreRule,
  SourceLookup,
} from "./types.js";

/**
 * Every adapter that ships with vibespector.
 *
 * Order here is irrelevant — {@link detectAdapters} sorts by measured
 * confidence — but the list is what a future `vibespector-adapter-svelte`
 * would be appended to, which is the whole reason the interface exists.
 */
export const BUILT_IN_ADAPTERS: readonly FrameworkAdapter[] = [nextAdapter, reactAdapter];

export interface AdapterChain {
  /** Adapters that claimed the project, most confident first, `generic` last. */
  adapters: FrameworkAdapter[];
  /** What the snapshot reports. `generic` is excluded: it is not a framework. */
  frameworks: DetectedFramework[];
}

/**
 * Runs every detector and composes the ones that claimed the project.
 *
 * Composition rather than selection, because a Next project is also a React
 * project and both have something true to say about the same file. Next runs
 * first because it detects higher, so its knowledge of `app/page.tsx` wins over
 * React's "it is a `.tsx`, so it is a component" — and React still answers for
 * every file under `components/` that Next has no opinion about.
 *
 * `generic` is always appended and never reported. It exists so that every
 * other adapter can return "no opinion" without the chain running off the end,
 * and a project matching no framework must report an empty list rather than
 * claiming to be a framework called "generic".
 */
export async function detectAdapters(
  ctx: AnalysisContext,
  candidates: readonly FrameworkAdapter[] = BUILT_IN_ADAPTERS,
): Promise<AdapterChain> {
  const scored: Array<{ adapter: FrameworkAdapter; confidence: number }> = [];

  for (const adapter of candidates) {
    let confidence = 0;
    try {
      confidence = clamp(await adapter.detect(ctx));
    } catch {
      // A detector that throws has told us it does not understand this project.
      // That is a "no", not a reason to lose every other adapter.
      confidence = 0;
    }
    if (confidence > 0) scored.push({ adapter, confidence });
  }

  scored.sort(
    (a, b) => b.confidence - a.confidence || a.adapter.id.localeCompare(b.adapter.id),
  );

  return {
    adapters: [...scored.map((entry) => entry.adapter), genericAdapter],
    frameworks: scored.map((entry) => ({
      id: entry.adapter.id,
      confidence: entry.confidence,
      ...versionOf(ctx, entry.adapter.id),
    })),
  };
}

/**
 * Asks each adapter in turn until one has an opinion.
 *
 * First answer wins rather than last, so the most confident adapter's knowledge
 * is never overwritten by a more generic one that happened to run later.
 */
export function classifyWith(
  adapters: readonly FrameworkAdapter[],
  file: FileRef,
  sources: SourceLookup,
): { kind: NodeKind; classifiedBy: string } {
  const sf = sources.get(file.id);
  for (const adapter of adapters) {
    const kind = adapter.classify(file, sf);
    if (kind !== undefined) return { kind, classifiedBy: adapter.id };
  }
  return { kind: "unknown", classifiedBy: "none" };
}

/**
 * Merges every adapter's metadata for one file, first writer wins per field.
 *
 * Per field rather than per adapter, so React can contribute props to a file
 * whose `runtime` Next already decided, without either having to know the other
 * exists.
 */
export function enrichWith(
  adapters: readonly FrameworkAdapter[],
  file: FileRef,
  sources: SourceLookup,
): Partial<GraphNode> {
  const sf = sources.get(file.id);
  const merged: Record<string, unknown> = {};

  for (const adapter of adapters) {
    for (const [key, value] of Object.entries(adapter.enrich(file, sf))) {
      if (value === undefined) continue;
      if (key in merged) continue;
      merged[key] = value;
    }
  }

  return merged as Partial<GraphNode>;
}

/**
 * Collects entry points from every adapter.
 *
 * Keyed by path with the first claim winning, because two adapters agreeing
 * that a file is alive is not two facts — and the more confident adapter's
 * reason is the one worth showing.
 */
export async function collectEntryPoints(
  adapters: readonly FrameworkAdapter[],
  ctx: AnalysisContext,
): Promise<Map<string, { reason: string; source: string }>> {
  const found = new Map<string, { reason: string; source: string }>();

  for (const adapter of adapters) {
    let rules: EntryPointRule[] = [];
    try {
      rules = await adapter.entryPoints(ctx);
    } catch {
      rules = [];
    }
    for (const rule of rules) {
      // A rule naming a file the graph does not have is a stale convention, not
      // a node to invent.
      if (!ctx.nodes.has(rule.path)) continue;
      if (found.has(rule.path)) continue;
      found.set(rule.path, { reason: rule.reason, source: adapter.id });
    }
  }

  return found;
}

export async function collectIgnores(
  adapters: readonly FrameworkAdapter[],
  ctx: AnalysisContext,
): Promise<IgnoreRule[]> {
  const rules: IgnoreRule[] = [];
  const seen = new Set<string>();

  for (const adapter of adapters) {
    let produced: IgnoreRule[] = [];
    try {
      produced = await adapter.deadCodeIgnores(ctx);
    } catch {
      produced = [];
    }
    for (const rule of produced) {
      if (seen.has(rule.pattern)) continue;
      seen.add(rule.pattern);
      rules.push(rule);
    }
  }

  return rules;
}

export function collectImpliedDependencies(
  adapters: readonly FrameworkAdapter[],
  ctx: AnalysisContext,
): Set<string> {
  const implied = new Set<string>();
  for (const adapter of adapters) {
    for (const name of adapter.impliedDependencies?.(ctx) ?? []) implied.add(name);
  }
  return implied;
}

/** Installed version of the framework, read from the manifest's dependency ranges. */
function versionOf(ctx: AnalysisContext, id: string): { version?: string } {
  const pkg = ctx.packageJson;
  if (pkg === undefined) return {};

  const declared =
    pkg.dependencies?.[id] ?? pkg.devDependencies?.[id] ?? pkg.peerDependencies?.[id];
  return declared === undefined ? {} : { version: declared };
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
