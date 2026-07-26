import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode, Snapshot, SymbolInfo } from "@vibespector/schema";
import {
  createEdgeId,
  createNodeId,
  extOf,
  folderOf,
  nameOf,
  parseSnapshot,
  type EdgeKind,
} from "@vibespector/schema";
import { minimalSnapshotInput } from "@vibespector/schema/testing";
import { deriveDetail, edgeLabel } from "./detail.js";

function node(path: string, overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id: createNodeId(path),
    path,
    name: nameOf(path),
    folder: folderOf(path),
    ext: extOf(path),
    kind: "component",
    runtime: "client",
    thirdParty: [],
    builtin: [],
    ...overrides,
  };
}

function edge(from: string, to: string, kind: EdgeKind = "import"): GraphEdge {
  return { id: createEdgeId(from, to, kind), from, to, kind };
}

const BUTTON = "src/components/Button.tsx";
const ACTIONS = "src/app/actions.ts";

function snapshot(): Snapshot {
  return parseSnapshot(
    minimalSnapshotInput({
      nodes: [
        node(BUTTON),
        node(ACTIONS, { kind: "server-action", runtime: "server" }),
        node("src/hooks/useCounter.ts", { kind: "hook" }),
        node("src/app/dashboard/page.tsx", { kind: "page", runtime: "server" }),
        node("src/types/user.ts", { kind: "type", runtime: "unknown" }),
      ],
      edges: [
        { ...edge(BUTTON, ACTIONS, "server-action"), crossesBoundary: true },
        edge(BUTTON, "src/hooks/useCounter.ts"),
        edge("src/app/dashboard/page.tsx", BUTTON),
        edge(ACTIONS, "src/types/user.ts", "type-only"),
      ],
    }),
  );
}

describe("deriveDetail", () => {
  it("returns null when nothing is selected", () => {
    expect(deriveDetail(snapshot(), null)).toBeNull();
  });

  it("returns null for a snapshot that has not loaded", () => {
    expect(deriveDetail(null, BUTTON)).toBeNull();
  });

  it("returns null for a path the snapshot does not know", () => {
    // A stale `?sel=` in a shared URL must render the rest of the app, not an
    // exception in a drawer.
    expect(deriveDetail(snapshot(), "src/deleted.tsx")).toBeNull();
  });

  it("separates what a file needs from what needs it", () => {
    const detail = deriveDetail(snapshot(), BUTTON);

    expect(detail?.imports.map((entry) => entry.id)).toEqual([
      ACTIONS,
      "src/hooks/useCounter.ts",
    ]);
    expect(detail?.importedBy.map((entry) => entry.id)).toEqual([
      "src/app/dashboard/page.tsx",
    ]);
  });

  it("carries the edge kind through, so an RPC does not read as an import", () => {
    const detail = deriveDetail(snapshot(), BUTTON);
    const action = detail?.imports.find((entry) => entry.id === ACTIONS);

    expect(action?.kind).toBe("server-action");
    expect(action?.crossesBoundary).toBe(true);
  });

  it("resolves each neighbour to its node so the drawer can show its kind", () => {
    const detail = deriveDetail(snapshot(), BUTTON);
    expect(detail?.imports[0]?.node?.kind).toBe("server-action");
  });

  it("survives an edge pointing at a node that is not in the snapshot", () => {
    const truncated = parseSnapshot(
      minimalSnapshotInput({
        nodes: [node(BUTTON)],
        edges: [edge(BUTTON, "src/gone.ts")],
      }),
    );

    const detail = deriveDetail(truncated, BUTTON);
    expect(detail?.imports).toEqual([
      {
        id: "src/gone.ts",
        node: undefined,
        kind: "import",
        specifier: undefined,
        crossesBoundary: false,
      },
    ]);
  });

  it("lists only the findings naming this file", () => {
    const withIssues = parseSnapshot(
      minimalSnapshotInput({
        nodes: [node(BUTTON), node(ACTIONS)],
        issues: [
          {
            id: "unused-export:src/app/actions.ts",
            type: "unused-export",
            severity: "warning",
            message: "deleteUser is exported but never imported.",
            nodes: [ACTIONS],
            symbols: ["deleteUser"],
            detectedBy: "knip",
            reason: "No module imports it.",
            confidence: 1,
          },
        ],
      }),
    );

    expect(deriveDetail(withIssues, BUTTON)?.issues).toEqual([]);
    expect(deriveDetail(withIssues, ACTIONS)?.issues).toHaveLength(1);
  });
});

describe("deriveDetail symbol ordering", () => {
  function symbol(name: string, kind: SymbolInfo["kind"]): SymbolInfo {
    return { name, kind, exported: true, isDefault: false, line: 1 };
  }

  it("puts the component first, whatever order it was declared in", () => {
    // The props table is why the drawer was opened. Three exported constants
    // declared above it must not push it off the top of the panel.
    const withSymbols = parseSnapshot(
      minimalSnapshotInput({
        nodes: [
          node(BUTTON, {
            symbols: [
              symbol("ButtonProps", "interface"),
              symbol("DEFAULTS", "const"),
              symbol("Button", "component"),
              symbol("useButton", "hook"),
            ],
          }),
        ],
      }),
    );

    expect(deriveDetail(withSymbols, BUTTON)?.symbols.map((entry) => entry.name)).toEqual(
      ["Button", "useButton", "DEFAULTS", "ButtonProps"],
    );
  });
});

describe("edgeLabel", () => {
  it("names the kinds a reader cannot otherwise distinguish", () => {
    expect(edgeLabel("type-only")).toBe("type");
    expect(edgeLabel("dynamic-import")).toBe("lazy");
    expect(edgeLabel("server-action")).toBe("rpc");
  });

  it("leaves a plain import unlabelled", () => {
    // Badging every row "import" is noise on the majority case and makes the
    // three that matter harder to spot, not easier.
    expect(edgeLabel("import")).toBeUndefined();
  });
});
