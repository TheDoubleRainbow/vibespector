import { Node, type SourceFile } from "ts-morph";
import type { GraphNode, SymbolInfo, SymbolKind } from "@vibespector/schema";
import {
  extractProps,
  functionOf,
  isComponentDeclaration,
  nameOfDeclaration,
} from "../adapters/react/props.js";
import type { AnalysisContext } from "../context.js";
import type { Stage, StageOutcome } from "../pipeline.js";
import { readDoc, readFileDoc } from "../util/docs.js";

/**
 * Fills in what each file exports, and what those exports look like.
 *
 * This is the stage that turns a node from a box with a filename into something
 * worth clicking: the file's own description, the symbols it exports, and — for
 * components — the props you would have to supply to use one.
 *
 * Everything here is syntax. No type checker is built, no modules are resolved,
 * and the extractor never leaves the file it is looking at. That boundary is
 * PLAN §7's risk #2 written down as code: `ComponentProps<typeof X>`, spreads,
 * HOCs and generics all report `unresolved` and the stage moves on. The
 * alternative is a whole-program type check on every scan, and a prop table
 * that is *usually* right is worse than one that says when it is not.
 */
export const symbolsStage: Stage = {
  id: "04-symbols",

  run(ctx: AnalysisContext): Promise<StageOutcome> {
    const sources = ctx.sources;
    if (sources === undefined) {
      return Promise.resolve({
        skipped: true,
        note: "No parsed sources — 03-framework did not run.",
      });
    }

    let documented = 0;
    let components = 0;
    let unresolved = 0;

    for (const node of ctx.nodes.values()) {
      const sf = sources.get(node.id);
      if (sf === undefined) continue;

      const doc = readFileDoc(sf);
      if (doc !== undefined) {
        node.doc = doc;
        documented += 1;
      }

      const symbols = readSymbols(sf, node);
      if (symbols.length > 0) node.symbols = symbols;

      for (const symbol of symbols) {
        if (symbol.kind !== "component") continue;
        components += 1;
        if (symbol.propsResolution === "unresolved") unresolved += 1;
      }
    }

    return Promise.resolve({
      note:
        `${documented} documented files, ${components} components` +
        (unresolved === 0 ? "" : `, ${unresolved} with props we could not read`),
    });
  },
};

/**
 * The file's own exported declarations, in source order.
 *
 * Re-exports (`export { x } from "./y"`) are recorded by name with kind
 * `unknown`: the symbol genuinely is part of this module's surface — which is
 * what makes a barrel's re-export separately dead-able — but its kind and doc
 * live in the file it came from, and inventing them here would put two
 * different answers in the snapshot for the same declaration.
 */
function readSymbols(sf: SourceFile, node: GraphNode): SymbolInfo[] {
  const symbols: SymbolInfo[] = [];
  const seen = new Set<string>();

  const push = (symbol: SymbolInfo): void => {
    const key = `${symbol.name}:${String(symbol.isDefault)}`;
    if (seen.has(key)) return;
    seen.add(key);
    symbols.push(symbol);
  };

  for (const statement of sf.getStatements()) {
    if (Node.isVariableStatement(statement)) {
      if (!statement.isExported()) continue;
      for (const declaration of statement.getDeclarations()) {
        push(describe(declaration, sf, node, statement.isDefaultExport()));
      }
      continue;
    }

    if (
      Node.isFunctionDeclaration(statement) ||
      Node.isClassDeclaration(statement) ||
      Node.isInterfaceDeclaration(statement) ||
      Node.isTypeAliasDeclaration(statement) ||
      Node.isEnumDeclaration(statement)
    ) {
      if (!statement.isExported()) continue;
      push(describe(statement, sf, node, statement.isDefaultExport()));
      continue;
    }

    if (Node.isExportAssignment(statement)) {
      const expression = statement.getExpression();
      // `export default Foo` where `Foo` is declared above is the same symbol,
      // already recorded; only mark it as the default.
      const name = Node.isIdentifier(expression) ? expression.getText() : "default";
      const existing = symbols.find((symbol) => symbol.name === name);
      if (existing !== undefined) {
        existing.isDefault = true;
        continue;
      }
      push({
        name,
        kind: "unknown",
        exported: true,
        isDefault: true,
        line: lineOf(statement),
      });
      continue;
    }

    if (Node.isExportDeclaration(statement)) {
      const isTypeOnly = statement.isTypeOnly();
      for (const element of statement.getNamedExports()) {
        push({
          name: element.getAliasNode()?.getText() ?? element.getNameNode().getText(),
          kind: isTypeOnly || element.isTypeOnly() ? "type" : "unknown",
          exported: true,
          isDefault: false,
          line: lineOf(element),
        });
      }
    }
  }

  return symbols;
}

function describe(
  declaration: Node,
  sf: SourceFile,
  node: GraphNode,
  isDefault: boolean,
): SymbolInfo {
  const name = nameOfDeclaration(declaration) ?? "default";
  const kind = kindOf(declaration, node);
  const doc = Node.isJSDocable(declaration) ? readDoc(declaration) : undefined;

  const symbol: SymbolInfo = {
    name,
    kind,
    exported: true,
    isDefault,
    line: lineOf(declaration),
    ...(doc === undefined ? {} : { doc }),
  };

  if (kind === "component") {
    const extracted = extractProps(declaration, sf);
    if (extracted !== undefined) {
      symbol.props = extracted.props;
      symbol.propsResolution = extracted.resolution;
    }
  }

  return symbol;
}

/**
 * What kind of thing a declaration is.
 *
 * `component` and `hook` are checked before the syntactic kinds because they
 * are the useful answers: knowing `Button` is a function is true and worthless,
 * knowing it is a component is what puts a prop table in the detail card.
 *
 * A component is only ever looked for in a file the adapters already classified
 * as one — a `util` module exporting a PascalCase factory that happens to
 * return JSX is not a React component, and the framework adapter is the thing
 * that knows the difference.
 */
function kindOf(declaration: Node, node: GraphNode): SymbolKind {
  const name = nameOfDeclaration(declaration);

  if (
    name !== undefined &&
    COMPONENT_HOST_KINDS.has(node.kind) &&
    isComponentDeclaration(declaration)
  ) {
    return "component";
  }

  if (name !== undefined && /^use[A-Z]/.test(name) && functionOf(declaration) !== undefined) {
    return "hook";
  }

  if (Node.isFunctionDeclaration(declaration)) return "function";
  if (Node.isClassDeclaration(declaration)) return "class";
  if (Node.isInterfaceDeclaration(declaration)) return "interface";
  if (Node.isTypeAliasDeclaration(declaration)) return "type";
  if (Node.isEnumDeclaration(declaration)) return "enum";

  if (Node.isVariableDeclaration(declaration)) {
    return functionOf(declaration) === undefined ? "const" : "function";
  }

  return "unknown";
}

/** Node kinds whose exports can reasonably be React components. */
const COMPONENT_HOST_KINDS = new Set<GraphNode["kind"]>([
  "component",
  "page",
  "layout",
  "story",
]);

function lineOf(node: Node): number {
  return node.getStartLineNumber();
}
