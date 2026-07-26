import { describe, expect, it } from "vitest";
import { probe, resolveSpecifier, type ResolverInput } from "./resolve.js";

const FILES = new Set([
  "src/app/page.tsx",
  "src/lib/format.ts",
  "src/lib/index.ts",
  "src/lib/deep/index.ts",
  "src/types/user.ts",
  "packages/core/src/index.ts",
  "packages/core/src/user.ts",
  "packages/core-extras/src/index.ts",
]);

function input(overrides: Partial<ResolverInput> = {}): ResolverInput {
  return {
    files: FILES,
    root: "/repo",
    tsconfig: {
      path: "/repo/tsconfig.json",
      baseUrl: "/repo",
      paths: { "@/*": ["./src/*"], "@/lib/*": ["./src/lib/*"] },
    },
    workspaces: [
      { name: "@fixture/core", dir: "packages/core", entry: "packages/core/src/index.ts" },
      {
        name: "@fixture/core-extras",
        dir: "packages/core-extras",
        entry: "packages/core-extras/src/index.ts",
      },
    ],
    ...overrides,
  };
}

describe("probe", () => {
  it("finds a file named without its extension", () => {
    expect(probe("src/lib/format", FILES)).toBe("src/lib/format.ts");
  });

  it("maps a compiled-output specifier back to its source", () => {
    // TypeScript ESM imports the file it will *become*, not the one on disk.
    expect(probe("src/lib/format.js", FILES)).toBe("src/lib/format.ts");
  });

  it("falls back to a directory index", () => {
    expect(probe("src/lib", FILES)).toBe("src/lib/index.ts");
    expect(probe("src/lib/deep", FILES)).toBe("src/lib/deep/index.ts");
  });

  it("refuses to escape the project root", () => {
    expect(probe("../outside/thing.ts", FILES)).toBeUndefined();
  });

  it("returns nothing for a path that does not exist", () => {
    expect(probe("src/nope", FILES)).toBeUndefined();
  });
});

describe("resolveSpecifier", () => {
  it("resolves relative imports against the importing file", () => {
    expect(resolveSpecifier("src/lib/format.ts", "./index", input())).toEqual({
      kind: "file",
      target: "src/lib/index.ts",
    });
  });

  it("reports a relative import that points nowhere", () => {
    const result = resolveSpecifier("src/lib/format.ts", "./gone", input());
    expect(result.kind).toBe("unresolved");
  });

  it("applies tsconfig path aliases", () => {
    expect(resolveSpecifier("src/app/page.tsx", "@/types/user", input())).toEqual({
      kind: "file",
      target: "src/types/user.ts",
    });
  });

  it("prefers the longest matching alias", () => {
    // Both `@/*` and `@/lib/*` match `@/lib/format`. TypeScript takes the more
    // specific rule, and so must we, or the two can resolve differently.
    expect(resolveSpecifier("src/app/page.tsx", "@/lib/format", input())).toEqual({
      kind: "file",
      target: "src/lib/format.ts",
    });
  });

  it("reports an alias that matches but resolves to nothing", () => {
    const result = resolveSpecifier("src/app/page.tsx", "@/missing/file", input());
    expect(result).toMatchObject({ kind: "unresolved" });
  });

  it.each([
    "./app.css",
    "./App.svelte",
    "./styles.module.scss",
    "./logo.svg",
    "@/data/countries.json",
  ])("ignores %s rather than calling it a broken import", (specifier) => {
    // These are correct code the graph has no node for. Flagging them is a
    // false positive on the first run against any real project.
    expect(resolveSpecifier("src/app/page.tsx", specifier, input())).toMatchObject({
      kind: "ignored",
    });
  });

  it("still reports an extensionless import that points nowhere", () => {
    expect(resolveSpecifier("src/app/page.tsx", "./deleted-helper", input())).toMatchObject(
      { kind: "unresolved" },
    );
  });

  it("does not mistake a dotted directory for an extension", () => {
    expect(resolveSpecifier("src/app/page.tsx", "../v1.2/thing", input())).toMatchObject({
      kind: "unresolved",
    });
  });

  it("resolves a workspace package to its entry file", () => {
    expect(resolveSpecifier("apps/web/src/main.ts", "@fixture/core", input())).toEqual({
      kind: "file",
      target: "packages/core/src/index.ts",
    });
  });

  it("resolves a workspace subpath", () => {
    expect(
      resolveSpecifier("apps/web/src/main.ts", "@fixture/core/user", input()),
    ).toEqual({ kind: "file", target: "packages/core/src/user.ts" });
  });

  it("does not let a shorter package name swallow a longer one", () => {
    expect(
      resolveSpecifier("apps/web/src/main.ts", "@fixture/core-extras", input()),
    ).toEqual({ kind: "file", target: "packages/core-extras/src/index.ts" });
  });

  it("classifies node builtins with and without the prefix", () => {
    expect(resolveSpecifier("a.ts", "node:url", input())).toEqual({
      kind: "builtin",
      name: "url",
    });
    expect(resolveSpecifier("a.ts", "fs", input())).toEqual({
      kind: "builtin",
      name: "fs",
    });
  });

  it("keeps the full specifier for third-party subpaths", () => {
    // `next/server` and `react-dom/client` are the specifiers a reader will
    // search for. Collapsing them to the package name loses that.
    expect(resolveSpecifier("a.ts", "next/server", input())).toEqual({
      kind: "third-party",
      name: "next/server",
    });
  });

  it("treats a bare specifier as third-party when no alias claims it", () => {
    expect(resolveSpecifier("a.ts", "date-fns", input())).toEqual({
      kind: "third-party",
      name: "date-fns",
    });
  });

  it("works with no tsconfig at all", () => {
    const result = resolveSpecifier(
      "src/app/page.tsx",
      "@/types/user",
      input({ tsconfig: undefined }),
    );
    expect(result).toEqual({ kind: "third-party", name: "@/types/user" });
  });
});
