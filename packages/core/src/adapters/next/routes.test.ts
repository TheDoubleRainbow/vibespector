import { describe, expect, it } from "vitest";
import { routeFileOf } from "./routes.js";

describe("routeFileOf — App Router", () => {
  it.each([
    ["app/page.tsx", "page", "App Router page"],
    ["src/app/page.tsx", "page", "App Router page"],
    ["src/app/dashboard/page.tsx", "page", "App Router page"],
    ["src/app/api/health/route.ts", "api-route", "App Router route handler"],
    ["src/app/dashboard/loading.tsx", "layout", "App Router loading UI"],
    ["src/app/error.tsx", "layout", "App Router error UI"],
    ["src/app/not-found.tsx", "layout", "App Router not-found UI"],
    ["src/app/(marketing)/template.tsx", "layout", "App Router template"],
  ])("recognises %s", (id, kind, reason) => {
    expect(routeFileOf(id)).toEqual({ path: id, kind, reason });
  });

  it("names the root layout separately from a nested one", () => {
    // The root layout is the one file always present and always loaded, and
    // "App Router root layout" is a more useful sentence than the generic one.
    expect(routeFileOf("src/app/layout.tsx")?.reason).toBe("App Router root layout");
    expect(routeFileOf("src/app/dashboard/layout.tsx")?.reason).toBe("App Router layout");
  });

  it("ignores a file whose name is not a convention", () => {
    expect(routeFileOf("src/app/actions.ts")).toBeUndefined();
    expect(routeFileOf("src/app/dashboard/Chart.tsx")).toBeUndefined();
  });
});

describe("routeFileOf — Pages Router", () => {
  it("treats placement as the convention rather than the filename", () => {
    expect(routeFileOf("pages/about.tsx")).toMatchObject({
      kind: "page",
      reason: "Pages Router page",
    });
    expect(routeFileOf("src/pages/api/users.ts")).toMatchObject({
      kind: "api-route",
      reason: "Pages Router API route",
    });
  });

  it("recognises the underscore-prefixed framework hooks", () => {
    expect(routeFileOf("pages/_app.tsx")).toMatchObject({
      kind: "layout",
      reason: "Pages Router custom App",
    });
    expect(routeFileOf("pages/_document.tsx")?.reason).toBe(
      "Pages Router custom Document",
    );
  });
});

describe("routeFileOf — root-level conventions", () => {
  it.each([
    ["middleware.ts", "middleware", "Next middleware"],
    ["src/middleware.ts", "middleware", "Next middleware"],
    ["instrumentation.ts", "middleware", "Next instrumentation hook"],
    ["next.config.mjs", "config", "Next configuration"],
    ["next.config.ts", "config", "Next configuration"],
  ])("recognises %s", (id, kind, reason) => {
    expect(routeFileOf(id)).toEqual({ path: id, kind, reason });
  });
});

describe("routeFileOf — anchoring", () => {
  it("does not treat a folder named `pages` deeper in the tree as a router", () => {
    // `src/components/pages/List.tsx` is a component that happens to live in a
    // folder called pages. Calling it a route makes it an entry point, and an
    // entry point can never be reported unused however dead it is.
    expect(routeFileOf("src/components/pages/List.tsx")).toBeUndefined();
    expect(routeFileOf("packages/ui/src/app/page.tsx")).toBeUndefined();
  });

  it("ignores files that are not modules", () => {
    expect(routeFileOf("src/app/page.css")).toBeUndefined();
    expect(routeFileOf("src/app/opengraph-image.png")).toBeUndefined();
  });
});
