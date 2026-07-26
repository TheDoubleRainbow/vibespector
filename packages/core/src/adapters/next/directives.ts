import { Node, type SourceFile } from "ts-morph";

export type Directive = "use client" | "use server";

/**
 * Reads a module's directive prologue.
 *
 * Only the prologue counts, which is not pedantry — it is what React and the
 * bundlers enforce. A `"use client"` string sitting anywhere below the first
 * statement is an ordinary expression with no effect, and treating it as a
 * directive would mark a module client-side because of a comment-like line in
 * the middle of a file.
 *
 * Both quote styles and both directives are accepted; the first directive in
 * the prologue wins, since a module declaring both is malformed and the first
 * is what a bundler would act on.
 */
export function readDirective(sf: SourceFile | undefined): Directive | undefined {
  if (sf === undefined) return undefined;

  for (const statement of sf.getStatements()) {
    if (!Node.isExpressionStatement(statement)) return undefined;

    const expression = statement.getExpression();
    if (!Node.isStringLiteral(expression) && !Node.isNoSubstitutionTemplateLiteral(expression)) {
      return undefined;
    }

    const text = expression.getLiteralValue();
    if (text === "use client" || text === "use server") return text;
    // Some other prologue directive, `"use strict"` most likely. Keep looking:
    // it is legal for `"use strict"` to precede `"use client"`.
  }

  return undefined;
}
