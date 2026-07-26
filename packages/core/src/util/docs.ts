import { Node, type JSDocableNode, type SourceFile } from "ts-morph";

/**
 * The JSDoc attached to a declaration, stripped of its markers.
 *
 * JSDoc only, not any leading comment. A `//` line above a function is
 * frequently a note to the next maintainer — "TODO: this is a mess" — and
 * rendering that as the description of a symbol in a detail card would put the
 * wrong sentence in the most prominent place in the UI. A JSDoc block is an
 * explicit claim that the text describes the thing below it.
 *
 * The last block wins when there are several, matching how TypeScript itself
 * resolves a declaration's documentation.
 */
export function readDoc(node: JSDocableNode): string | undefined {
  const blocks = node.getJsDocs();
  const last = blocks[blocks.length - 1];
  if (last === undefined) return undefined;

  const text = last.getDescription().trim();
  return text === "" ? undefined : normalise(text);
}

/**
 * The file's own leading comment — the "what is this file for" line.
 *
 * Unlike a declaration's doc, a plain `//` block is accepted here: a file-level
 * banner comment is overwhelmingly written with `//`, and there is no
 * competing convention for it to be confused with.
 *
 * Only comments before the first statement count, and only when they are not
 * that statement's own JSDoc — otherwise every file whose first export is
 * documented would take that export's description as the whole file's summary.
 */
export function readFileDoc(sf: SourceFile): string | undefined {
  const first = sf.getStatements()[0];
  const ranges =
    first === undefined
      ? sf.getLeadingCommentRanges()
      : first.getLeadingCommentRanges();

  const own = new Set(
    first !== undefined && Node.isJSDocable(first)
      ? first.getJsDocs().map((doc) => doc.getPos())
      : [],
  );

  const lines: string[] = [];
  for (const range of ranges) {
    if (own.has(range.getPos())) continue;
    lines.push(stripMarkers(range.getText()));
  }

  const text = lines.join("\n").trim();
  return text === "" ? undefined : normalise(text);
}

/** Removes `//`, `/*`, `*\/` and the leading `*` of each continuation line. */
function stripMarkers(raw: string): string {
  if (raw.startsWith("//")) {
    return raw
      .split("\n")
      .map((line) => line.replace(/^\s*\/\/+ ?/, ""))
      .join("\n");
  }

  return raw
    .replace(/^\/\*+/, "")
    .replace(/\*+\/$/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\*+ ?/, ""))
    .join("\n");
}

/**
 * Collapses hard-wrapped prose while keeping paragraph breaks.
 *
 * Comments are wrapped to 80 columns in source and rendered into a box of
 * unknown width in the UI. Preserving the source's line breaks would produce
 * text that wraps twice; discarding the blank lines too would run separate
 * paragraphs together.
 */
function normalise(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .join(" "),
    )
    .filter((paragraph) => paragraph !== "")
    .join("\n\n");
}
