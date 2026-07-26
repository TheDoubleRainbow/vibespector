import { describe, expect, it } from "vitest";
import {
  createEdgeId,
  createNodeId,
  extOf,
  folderOf,
  nameOf,
  toPosix,
} from "./index.js";

describe("path helpers", () => {
  it("normalises Windows separators", () => {
    expect(toPosix("src\\app\\page.tsx")).toBe("src/app/page.tsx");
    expect(createNodeId("src\\lib\\format.ts")).toBe("src/lib/format.ts");
  });

  it("splits paths into folder, name and extension", () => {
    expect(folderOf("src/app/page.tsx")).toBe("src/app");
    expect(nameOf("src/app/page.tsx")).toBe("page.tsx");
    expect(extOf("src/app/page.tsx")).toBe("tsx");
  });

  it("treats root-level files as having no folder", () => {
    expect(folderOf("next.config.mjs")).toBe("");
    expect(nameOf("next.config.mjs")).toBe("next.config.mjs");
  });

  it("treats dotfiles as extensionless", () => {
    // `.gitignore` is not a `gitignore` file — reporting an extension here
    // would put dotfiles in their own bogus bucket in every kind breakdown.
    expect(extOf(".gitignore")).toBe("");
    expect(extOf("src/.env.local")).toBe("local");
    expect(extOf("Makefile")).toBe("");
  });

  it("lowercases extensions", () => {
    expect(extOf("src/App.TSX")).toBe("tsx");
  });
});

describe("createEdgeId", () => {
  it("keeps a value import and a type-only import distinct", () => {
    const value = createEdgeId("a.ts", "b.ts", "import");
    const typeOnly = createEdgeId("a.ts", "b.ts", "type-only");

    expect(value).not.toBe(typeOnly);
  });

  it("is stable for the same inputs", () => {
    expect(createEdgeId("a.ts", "b.ts", "import")).toBe(
      createEdgeId("a.ts", "b.ts", "import"),
    );
  });
});
