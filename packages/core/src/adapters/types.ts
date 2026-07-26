import type { SourceFile } from "ts-morph";
import type { GraphNode, NodeKind } from "@vibespector/schema";
import type { AnalysisContext } from "../context.js";

/**
 * The single extension point for framework knowledge.
 *
 * Everything the pipeline knows about Next, React, or any framework added later
 * arrives through this interface and nowhere else. That is what keeps
 * `svelte`/`vue` support a new directory rather than a change to five stages,
 * and it is why the adapters are composed rather than selected: a Next project
 * is also a React project, and both have something to say about the same file.
 *
 * Two shapes appear here that {@link https://github.com/thedoublerainbow/vibespector PLAN §5}
 * did not anticipate, both forced by composition:
 *
 * - `classify` and `enrich` may answer `undefined`, meaning "no opinion". With a
 *   single adapter a `NodeKind` return is fine; with a chain, an adapter that
 *   must return *something* would force every adapter to guess, and the first
 *   guess would win over the adapter that actually knew. `generic` always
 *   answers, so the chain always terminates.
 * - `refine` exists because the two most valuable Next facts — which modules run
 *   on the client, and which import edges are really RPCs — are properties of
 *   the whole graph, not of one file. `'use client'` propagates transitively
 *   down the import graph; no per-file hook can express that.
 */
export interface FrameworkAdapter {
  /** Stable id: `next`, `react`, `generic`. Recorded on every node it classifies. */
  readonly id: string;
  /**
   * Adapter this one builds on, e.g. `next` extends `react`.
   *
   * Documentation rather than machinery — composition already runs adapters in
   * confidence order, and Next always outranks React on a project that has
   * both. It exists so the relationship is legible from the adapter itself.
   */
  readonly extends?: string;

  /**
   * Confidence, 0..1, that this adapter describes the project.
   *
   * `0` means "not this framework" and keeps the adapter out of the chain and
   * out of the reported framework list.
   */
  detect(ctx: AnalysisContext): Promise<number>;

  /** Files reachable by convention rather than by import. Never flagged unused. */
  entryPoints(ctx: AnalysisContext): Promise<EntryPointRule[]>;

  /** Paths excluded from dead-code analysis, each with a reason shown in the UI. */
  deadCodeIgnores(ctx: AnalysisContext): Promise<IgnoreRule[]>;

  /**
   * Packages the framework loads at runtime without any source file importing
   * them.
   *
   * `react-dom` under Next is the canonical case: it is a required dependency
   * that appears in no `import` statement, and reporting it as unused is the
   * kind of false positive that gets a dead-code tool switched off.
   */
  impliedDependencies?(ctx: AnalysisContext): string[];

  /** Per-file classification. `undefined` means "no opinion, ask the next adapter". */
  classify(file: FileRef, sf: SourceFile | undefined): NodeKind | undefined;

  /** Framework-aware per-file metadata. Merged in chain order, first writer wins. */
  enrich(file: FileRef, sf: SourceFile | undefined): Partial<GraphNode>;

  /**
   * Whole-graph pass, run after every node has been classified.
   *
   * For facts that are properties of the graph rather than of a file: runtime
   * propagation across import edges, and reclassifying a client → `'use server'`
   * import as the RPC it actually is.
   */
  refine?(ctx: AnalysisContext, sources: SourceLookup): void;
}

/** What `classify` and `enrich` are told about the file they are looking at. */
export interface FileRef {
  /** Node id, which is the posix path relative to the project root. */
  id: string;
  /** Basename including extension. */
  name: string;
  /** Posix directory relative to root. `""` at the root. */
  folder: string;
  /** Extension without the dot, lowercased. */
  ext: string;
  /** The node as built so far. Read-only to an adapter; write through the return value. */
  node: Readonly<GraphNode>;
}

/**
 * A file that is alive by convention.
 *
 * The reason is required and is written for a human, because the first question
 * anyone asks about a dead-code report is "why is *that* one not flagged?" and
 * the second is "why is this one?".
 */
export interface EntryPointRule {
  /** Node id. Rules naming a file that is not in the graph are dropped. */
  path: string;
  reason: string;
}

export interface IgnoreRule {
  /**
   * Node id, or a posix prefix ending in `/` covering a directory.
   *
   * Deliberately not a glob. Every rule any adapter needs is either one file or
   * one directory, and a glob engine here would be a dependency and a matching
   * surprise in exchange for expressiveness nobody used.
   */
  pattern: string;
  reason: string;
}

/** Read-only access to the parsed source of any node, for whole-graph passes. */
export interface SourceLookup {
  get(id: string): SourceFile | undefined;
}
