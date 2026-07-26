import { resolve } from "node:path";
import type { SourceFile } from "ts-morph";
import { toPosix, type GraphNode, type NodeKind } from "@vibespector/schema";
import type { AnalysisContext } from "../../context.js";
import { readTextFile } from "../../util/fs.js";
import { forwardIndex, reachableFrom } from "../../util/reachability.js";
import { probe } from "../../util/resolve.js";
import { classifyByConvention, containsJsx, isHook } from "../conventions.js";
import type {
  EntryPointRule,
  FileRef,
  FrameworkAdapter,
  IgnoreRule,
} from "../types.js";

/**
 * Plain React: components, hooks, and an entry point nothing imports.
 *
 * The interesting problem this adapter solves is the last one. A Vite SPA's
 * `main.tsx` has zero importers — its only reference in the entire project is a
 * `<script src>` in `index.html`, which is not part of the module graph at all.
 * That is the same failure mode as Next's convention files: the file that boots
 * the application reads as the deadest code in the repo.
 */
export const reactAdapter: FrameworkAdapter = {
  id: "react",

  async detect(ctx: AnalysisContext): Promise<number> {
    const pkg = ctx.packageJson;
    if (pkg === undefined) return 0;

    const deps = {
      ...pkg.dependencies,
      ...pkg.devDependencies,
      ...pkg.peerDependencies,
    };
    if (deps["react"] === undefined) return 0;

    // A declared dependency is the fact; JSX on disk only ever confirms it, and
    // a component library of `.ts` files with no JSX is still React.
    return 0.9;
  },

  /**
   * Entry points reachable from HTML rather than from an import.
   *
   * `index.html` is read directly. Vite's `resolve.alias` is not: v1 reads
   * tsconfig for aliases, and adding a second, differently-shaped alias source
   * here would create exactly the drift the `react-vite-spa` fixture exists to
   * document.
   */
  async entryPoints(ctx: AnalysisContext): Promise<EntryPointRule[]> {
    const rules: EntryPointRule[] = [];

    for (const html of HTML_CANDIDATES) {
      const source = await readTextFile(resolve(ctx.root, html));
      if (source === undefined) continue;

      for (const src of moduleScriptSources(source)) {
        const target = probe(src.replace(/^\//, ""), new Set(ctx.nodes.keys()));
        if (target === undefined) continue;
        rules.push({
          path: target,
          reason: `Referenced by <script type="module"> in ${html}`,
        });
      }
    }

    for (const id of ctx.nodes.keys()) {
      if (/^vite\.config\.[cm]?[jt]s$/.test(id)) {
        rules.push({ path: id, reason: "Vite configuration" });
      }
    }

    return rules;
  },

  deadCodeIgnores(): Promise<IgnoreRule[]> {
    return Promise.resolve([]);
  },

  /**
   * `react-dom` is loaded by every React app and imported by almost none of
   * them directly — `react-dom/client` is a subpath, and in a Next app nothing
   * imports it at all.
   */
  impliedDependencies(): string[] {
    return ["react", "react-dom"];
  },

  classify(file: FileRef, sf: SourceFile | undefined): NodeKind | undefined {
    // Conventions first: without this, `Button.test.tsx` is a component and the
    // whole test suite disappears from every report keyed on `kind`.
    const byConvention = classifyByConvention(file, sf);
    if (byConvention !== undefined) return byConvention;

    if (isHook(file, sf)) return "hook";
    if (file.ext === "tsx" || file.ext === "jsx") return "component";
    if (sf !== undefined && containsJsx(sf)) return "component";

    return undefined;
  },

  enrich(): Partial<GraphNode> {
    return {};
  },

  /**
   * Marks everything the browser entry can reach as client code.
   *
   * In a plain React app there is only one runtime, so this is close to
   * trivial — but "close to" is doing work: a module that nothing reachable
   * imports gets no runtime at all. `Legacy.tsx` is left `unknown` rather than
   * `client`, because it does not run anywhere, and saying it runs on the
   * client would be inventing a fact about dead code.
   *
   * Skipped entirely when a more specific adapter has already assigned
   * runtimes. Next has a real client/server split and this pass would flatten
   * it.
   */
  refine(ctx: AnalysisContext): void {
    if ([...ctx.nodes.values()].some((node) => node.runtime !== "unknown")) return;

    const roots: string[] = [];
    for (const [id, entry] of ctx.entryPoints) {
      const node = ctx.nodes.get(id);
      if (node === undefined) continue;
      // A config file runs in the build, not in the page.
      if (node.kind === "config") {
        node.runtime = "server";
        continue;
      }
      if (entry.source === "react") roots.push(id);
    }

    for (const id of reachableFrom(roots, forwardIndex(ctx.edges.values()))) {
      const node = ctx.nodes.get(id);
      if (node !== undefined && node.runtime === "unknown") node.runtime = "client";
    }
  },
};

const HTML_CANDIDATES = ["index.html", "public/index.html", "src/index.html"] as const;

/** `<script type="module" src="...">`, which is how Vite names its entry. */
function moduleScriptSources(html: string): string[] {
  const sources: string[] = [];
  const tag = /<script\b[^>]*>/gi;

  for (const match of html.matchAll(tag)) {
    const attributes = match[0];
    if (!/type\s*=\s*["']module["']/i.test(attributes)) continue;
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attributes);
    if (src?.[1] !== undefined) sources.push(toPosix(src[1]));
  }

  return sources;
}
