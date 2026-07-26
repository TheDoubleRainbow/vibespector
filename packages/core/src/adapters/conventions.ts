import { Node, SyntaxKind, type SourceFile } from "ts-morph";
import type { NodeKind } from "@vibespector/schema";
import type { FileRef } from "./types.js";

/**
 * Classifications that hold in any JavaScript project, framework or not.
 *
 * Shared by `generic` and `react` rather than living in `generic` alone,
 * because the chain runs the most confident adapter first: if React answered
 * `component` for every `.tsx` before anyone had looked at the filename,
 * `Button.test.tsx` would be a component and the test suite would vanish from
 * every dead-code report that trusts `kind`.
 *
 * Returns `undefined` when nothing here applies, which is the chain's "ask the
 * next adapter".
 */
export function classifyByConvention(
  file: FileRef,
  sf: SourceFile | undefined,
): NodeKind | undefined {
  if (isTest(file)) return "test";
  if (isStory(file)) return "story";
  if (isConfig(file)) return "config";
  if (file.name.endsWith(".d.ts")) return "type";
  if (sf !== undefined && exportsOnlyTypes(sf)) return "type";
  return undefined;
}

/** `*.test.*`, `*.spec.*`, or anything under a `__tests__` directory. */
export function isTest(file: FileRef): boolean {
  return (
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(file.name) ||
    file.folder.split("/").includes("__tests__")
  );
}

export function isStory(file: FileRef): boolean {
  return /\.(stories|story)\.[cm]?[jt]sx?$/.test(file.name);
}

/**
 * A build-tool config file.
 *
 * Matched on `*.config.*` plus the handful of tools that predate that
 * convention. These are real nodes in the graph — `next.config.mjs` genuinely
 * imports things — but they are configuration rather than application code, and
 * a reader scanning for their app does not want them coloured like it.
 */
export function isConfig(file: FileRef): boolean {
  if (/\.config\.[cm]?[jt]sx?$/.test(file.name)) return true;
  return CONFIG_BASENAMES.has(file.name);
}

const CONFIG_BASENAMES = new Set([
  "postcss.config.js",
  "tailwind.config.js",
  ".eslintrc.js",
  ".eslintrc.cjs",
  "babel.config.js",
  "commitlint.config.js",
]);

/**
 * Whether every export in the file disappears at build time.
 *
 * A module that exports nothing but interfaces and type aliases is a `type`
 * node: it has no runtime, so it belongs to neither the client nor the server
 * graph, and an edge pointing at it is erased. Deciding this syntactically —
 * rather than waiting for `04-symbols` — is what lets `03-framework` classify
 * without the two stages having to run in the wrong order.
 *
 * A file with no exports at all is not a type module. `main.tsx` exports
 * nothing and is very much the entry point of the application.
 */
export function exportsOnlyTypes(sf: SourceFile): boolean {
  let types = 0;
  let values = 0;

  for (const statement of sf.getStatements()) {
    if (Node.isInterfaceDeclaration(statement) || Node.isTypeAliasDeclaration(statement)) {
      if (statement.isExported()) types += 1;
      continue;
    }

    if (
      Node.isFunctionDeclaration(statement) ||
      Node.isClassDeclaration(statement) ||
      Node.isEnumDeclaration(statement) ||
      Node.isModuleDeclaration(statement)
    ) {
      if (statement.isExported()) values += 1;
      continue;
    }

    if (Node.isVariableStatement(statement)) {
      if (statement.isExported()) values += statement.getDeclarations().length;
      continue;
    }

    if (Node.isExportAssignment(statement)) {
      values += 1;
      continue;
    }

    if (Node.isExportDeclaration(statement)) {
      if (statement.isTypeOnly()) {
        types += 1;
        continue;
      }
      const named = statement.getNamedExports();
      // `export * from "./x"` re-exports values as well as types.
      if (named.length === 0) {
        values += 1;
        continue;
      }
      for (const element of named) {
        if (element.isTypeOnly()) types += 1;
        else values += 1;
      }
    }
  }

  return values === 0 && types > 0;
}

/**
 * Whether the file is a React hook.
 *
 * Both halves of the test matter. The filename alone would call `useragent.ts` a
 * hook; the exports alone would miss a `hooks/pagination.ts` that exports
 * `usePagination` under a file named for the feature. Either signal is enough,
 * and the false-positive cost of `use` + uppercase is close to zero.
 */
export function isHook(file: FileRef, sf: SourceFile | undefined): boolean {
  const stem = file.name.replace(/\.[cm]?[jt]sx?$/, "");
  if (/^use[A-Z]/.test(stem)) return true;
  if (sf === undefined) return false;
  return exportedNames(sf).some((name) => /^use[A-Z]/.test(name));
}

/** Names of the file's own exported declarations. Re-exports are not followed. */
export function exportedNames(sf: SourceFile): string[] {
  const names: string[] = [];

  for (const statement of sf.getStatements()) {
    if (Node.isVariableStatement(statement)) {
      if (!statement.isExported()) continue;
      for (const declaration of statement.getDeclarations()) {
        names.push(declaration.getName());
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
      const name = statement.getName();
      if (name !== undefined) names.push(name);
      continue;
    }

    if (Node.isExportDeclaration(statement) && statement.getModuleSpecifier() === undefined) {
      for (const element of statement.getNamedExports()) {
        names.push(element.getNameNode().getText());
      }
    }
  }

  return names;
}

/**
 * Whether the file contains JSX anywhere.
 *
 * Used to separate a component from a util that merely lives in a `.tsx` file.
 * A syntactic scan rather than a type-directed one: `ReactElement` can be
 * produced without JSX and JSX can appear without producing a component, but
 * across real codebases the tag is the signal, and getting it from the parse we
 * already have costs nothing.
 */
export function containsJsx(sf: SourceFile): boolean {
  for (const kind of JSX_KINDS) {
    if (sf.getFirstDescendantByKind(kind) !== undefined) return true;
  }
  return false;
}

const JSX_KINDS = [
  SyntaxKind.JsxElement,
  SyntaxKind.JsxSelfClosingElement,
  SyntaxKind.JsxFragment,
] as const;
