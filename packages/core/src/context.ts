import type {
  DetectedFramework,
  EntryPoint,
  GitContext,
  GraphEdge,
  GraphNode,
  Group,
  Issue,
  Layout,
  ProjectInfo,
} from "@vibespector/schema";
import type { FrameworkAdapter, IgnoreRule } from "./adapters/types.js";
import type { ResolvedAnalyzeOptions } from "./options.js";
import type { SourceIndex } from "./util/sources.js";

/** The subset of `package.json` the pipeline actually reads. */
export interface PackageJsonLike {
  name?: string;
  version?: string;
  private?: boolean;
  type?: "module" | "commonjs";
  main?: string;
  module?: string;
  types?: string;
  exports?: unknown;
  packageManager?: string;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  [key: string]: unknown;
}

export interface TsconfigInfo {
  /** Absolute path of the tsconfig that was read. */
  path: string;
  /** Absolute directory that `paths` entries are resolved against. */
  baseUrl: string;
  /** `compilerOptions.paths`, after `extends` has been flattened. */
  paths: Record<string, string[]>;
}

/**
 * A package inside the repository, reachable by name rather than by path.
 *
 * Without this, every cross-package import in a monorepo is indistinguishable
 * from a dependency on npm, and the graph comes out as N disconnected islands.
 */
export interface WorkspacePackage {
  name: string;
  /** Posix directory relative to the project root. */
  dir: string;
  /** Entry specifier as declared, e.g. `./src/index.ts`. */
  entrySpecifier?: string;
  /**
   * Manifest field the entry came from.
   *
   * Recorded because it is the reason a file is an entry point, and entry-point
   * reasons are rendered verbatim: "package.json exports of @acme/ui" tells a
   * reader where to go and change it, where "declared entry" does not.
   */
  entryField?: "exports" | "module" | "main";
  /**
   * Node id the entry resolves to. Filled by `02-graph`, once the file set is
   * known — resolution needs to probe extensions against real files.
   */
  entry?: string;
}

/**
 * Mutable state threaded through the pipeline.
 *
 * Stages communicate exclusively through this object, never by calling each
 * other. That is what makes a stage failure survivable: whatever earlier stages
 * put here is still on the context, so the snapshot degrades instead of
 * vanishing.
 */
export interface AnalysisContext {
  /** Absolute project root. */
  readonly root: string;
  readonly options: ResolvedAnalyzeOptions;

  packageJson: PackageJsonLike | undefined;
  project: ProjectInfo;
  tsconfig: TsconfigInfo | undefined;
  workspaces: WorkspacePackage[];

  /**
   * Every source file discovered by `01-discover`, as posix root-relative ids.
   *
   * Not the same thing as the node set: nodes come from skott's own walk in
   * `02-graph`. Divergence between the two is reported as a stage note rather
   * than silently reconciled, because it always means an ignore rule is wrong.
   */
  files: string[];

  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  groups: Map<string, Group>;
  issues: Issue[];

  /**
   * Parsed source, shared by every stage that needs an AST.
   *
   * Created by `03-framework` and reused by `04-symbols`. Undefined before
   * then, and after a `03-framework` that failed — which is why every consumer
   * has to cope with its absence rather than assume the stage ran.
   */
  sources: SourceIndex | undefined;
  /** Adapters that claimed the project, most confident first, `generic` last. */
  adapters: FrameworkAdapter[];
  /** What the snapshot reports. Excludes `generic`, which is not a framework. */
  frameworks: DetectedFramework[];
  /** Files alive by convention rather than by import, keyed by node id. */
  entryPoints: Map<string, EntryPoint>;
  /** Adapter-supplied dead-code exclusions, each with a reason for the UI. */
  deadCodeIgnores: IgnoreRule[];
  /** Packages the framework loads without any source file importing them. */
  impliedDependencies: Set<string>;
  /**
   * Diff and history, once `06-git` has run.
   *
   * Undefined rather than a `none`-mode context when the stage did not run at
   * all: "git was not consulted" and "this is not a repository" are different
   * answers and the UI says different things about them.
   */
  git: GitContext | undefined;
  /**
   * Node positions, once `08-layout` has run.
   *
   * Left undefined rather than empty when layout is skipped, because the two
   * mean different things to the UI: no layout at all is "render the tree",
   * while a layout holding no positions would be "the graph is empty".
   */
  layout: Layout | undefined;
  /** Versions of everything that shaped the result. Surfaced in the snapshot. */
  engines: Record<string, string>;
}

export function createContext(
  root: string,
  options: ResolvedAnalyzeOptions,
): AnalysisContext {
  return {
    root,
    options,
    packageJson: undefined,
    project: { workspaces: [] },
    tsconfig: undefined,
    workspaces: [],
    files: [],
    nodes: new Map(),
    edges: new Map(),
    groups: new Map(),
    issues: [],
    sources: undefined,
    adapters: [],
    frameworks: [],
    entryPoints: new Map(),
    deadCodeIgnores: [],
    impliedDependencies: new Set(),
    git: undefined,
    layout: undefined,
    engines: {},
  };
}
