import { resolve } from "node:path";
import { Project, ScriptTarget, type SourceFile } from "ts-morph";
import type { SourceLookup } from "../adapters/types.js";

/**
 * Lazily parsed ts-morph source files, keyed by node id.
 *
 * One index shared by every stage that needs an AST, rather than one parse per
 * stage. `03-framework` has to look at declarations to tell a type-only module
 * from a util, and `04-symbols` walks the same trees again for exports and
 * props; parsing a large repo twice to answer two questions about the same
 * syntax would be the single most expensive thing the pipeline does.
 *
 * Lazy rather than eager because not every file gets asked about: a project
 * over the `--max-nodes` budget still classifies everything, but a stage that
 * bails early should not have paid for the files it never reached.
 */
export class SourceIndex implements SourceLookup {
  readonly #project: Project;
  readonly #root: string;
  readonly #cache = new Map<string, SourceFile | undefined>();

  constructor(root: string) {
    this.#root = root;
    this.#project = new Project({
      useInMemoryFileSystem: false,
      // No tsconfig, no type checker, no module resolution. Everything the
      // adapters and the symbol extractor need is syntax — declarations,
      // directives, JSDoc, type *nodes* — and asking TypeScript to build a
      // program would turn a millisecond parse into a whole-project type check
      // for information nothing here reads.
      skipAddingFilesFromTsConfig: true,
      skipFileDependencyResolution: true,
      skipLoadingLibFiles: true,
      compilerOptions: {
        allowJs: true,
        target: ScriptTarget.Latest,
        noResolve: true,
      },
    });
  }

  get(id: string): SourceFile | undefined {
    const cached = this.#cache.get(id);
    if (cached !== undefined || this.#cache.has(id)) return cached;

    let file: SourceFile | undefined;
    try {
      file = this.#project.addSourceFileAtPathIfExists(resolve(this.#root, id));
    } catch {
      // A file that cannot be parsed is not a reason to lose the whole stage.
      // Adapters treat `undefined` as "no syntax available" and fall back to
      // what the filename alone can tell them.
      file = undefined;
    }

    this.#cache.set(id, file);
    return file;
  }
}
