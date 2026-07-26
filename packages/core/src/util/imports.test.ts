import { describe, expect, it } from "vitest";
import { extractImports } from "./imports.js";

function kinds(source: string, fileName = "a.ts"): Record<string, string> {
  return Object.fromEntries(
    extractImports(fileName, source).map((record) => [record.specifier, record.kind]),
  );
}

describe("extractImports", () => {
  it("separates value imports from erased ones", () => {
    expect(
      kinds(`
        import { a } from "./value";
        import type { B } from "./type";
        import "./side-effect";
        import * as ns from "./namespace";
        import def from "./default";
      `),
    ).toEqual({
      "./value": "import",
      "./type": "type-only",
      "./side-effect": "import",
      "./namespace": "import",
      "./default": "import",
    });
  });

  it("treats an all-inline-type import as type-only", () => {
    // `import { type A, type B }` emits nothing, exactly like `import type`.
    // Checking only the declaration-level keyword would call this a runtime
    // dependency and inflate every blast radius that passes through it.
    expect(kinds(`import { type A, type B } from "./types";`)).toEqual({
      "./types": "type-only",
    });
  });

  it("treats a mixed import as a runtime import", () => {
    expect(kinds(`import { value, type A } from "./mixed";`)).toEqual({
      "./mixed": "import",
    });
  });

  it("classifies re-exports by what survives emit", () => {
    expect(
      kinds(`
        export { a } from "./values";
        export type { B } from "./types";
        export { type C } from "./inline-types";
        export * from "./star";
      `),
    ).toEqual({
      "./values": "import",
      "./types": "type-only",
      "./inline-types": "type-only",
      "./star": "import",
    });
  });

  it("finds dynamic imports wherever they are nested", () => {
    expect(
      kinds(`
        export async function load() {
          if (Math.random() > 0.5) {
            const { Heavy } = await import("./heavy");
            return Heavy;
          }
          return null;
        }
      `),
    ).toEqual({ "./heavy": "dynamic-import" });
  });

  it("finds require calls and import-equals", () => {
    expect(
      kinds(`
        const fs = require("node:fs");
        import legacy = require("./legacy");
      `),
    ).toEqual({ "node:fs": "require", "./legacy": "require" });
  });

  it("ignores specifiers it cannot read statically", () => {
    expect(
      kinds("const mod = await import(`./locale/${lang}`);"),
    ).toEqual({});
  });

  it("keeps a value and a type import of the same module apart", () => {
    const records = extractImports(
      "a.ts",
      `import { thing } from "./x";\nimport type { Thing } from "./x";`,
    );
    expect(records.map((record) => record.kind).sort()).toEqual([
      "import",
      "type-only",
    ]);
  });

  it("parses JSX in .js files instead of giving up on the first tag", () => {
    expect(
      kinds(`import React from "react";\nexport const A = () => <div />;`, "a.js"),
    ).toEqual({ react: "import" });
  });

  it("reports 1-based lines", () => {
    const [record] = extractImports("a.ts", `// leading\n\nimport { a } from "./a";`);
    expect(record?.line).toBe(3);
  });
});
