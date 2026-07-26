import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW, decodeView, encodeView, type ViewParams } from "./url.js";

describe("decodeView", () => {
  it("falls back to defaults for an empty query string", () => {
    expect(decodeView("")).toEqual(DEFAULT_VIEW);
  });

  it("reads every field", () => {
    expect(
      decodeView("?mode=dead&q=button&folders=src/app,src/lib&cl=cluster:0&sel=src/a.ts"),
    ).toEqual({
      mode: "dead",
      query: "button",
      folders: ["src/app", "src/lib"],
      cluster: "cluster:0",
      selected: "src/a.ts",
    });
  });

  it("ignores a mode it does not know", () => {
    // A URL from a future version must still render something, not crash into
    // an undefined mode branch.
    expect(decodeView("?mode=hologram").mode).toBe("overview");
  });

  it("treats an empty folder list as no filter rather than one empty folder", () => {
    expect(decodeView("?folders=").folders).toEqual([]);
  });
});

describe("encodeView", () => {
  it("omits everything at its default", () => {
    expect(encodeView(DEFAULT_VIEW)).toBe("");
  });

  it("writes only what changed", () => {
    expect(encodeView({ ...DEFAULT_VIEW, query: "card" })).toBe("?q=card");
  });

  it("round-trips through decode", () => {
    const view: ViewParams = {
      mode: "diff",
      query: "src/components",
      folders: ["src", "packages/ui"],
      cluster: "cluster:2",
      selected: "src/components/Button.tsx",
    };

    expect(decodeView(encodeView(view))).toEqual(view);
  });

  it("survives characters that need escaping", () => {
    const view: ViewParams = {
      ...DEFAULT_VIEW,
      query: "a b&c=d?e",
      selected: "src/[slug]/page.tsx",
    };

    expect(decodeView(encodeView(view))).toEqual(view);
  });
});
