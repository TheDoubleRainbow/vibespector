import type { EdgeKind } from "@vibespector/schema";
import type { Relation } from "./derive.js";

/**
 * Hues for the top-level folder colour slots.
 *
 * Evenly spaced around the wheel at one fixed lightness and chroma, so no folder
 * reads as more important than another — the ramp encodes identity, not rank.
 * The values are OKLCH because equal steps there are equal *perceived* steps;
 * the same spacing in HSL makes the yellows leap out and the blues disappear.
 *
 * Saturation stays low on purpose. `runtime` — the client/server split — takes
 * that channel when the Next adapter lands in M4, and a palette already running
 * at full chroma has nowhere left to say anything.
 */
const HUES = [215, 165, 300, 85, 265, 145, 25, 190, 330, 55] as const;

export function folderColor(index: number, alpha = 1): string {
  const hue = HUES[Math.abs(index) % HUES.length] ?? HUES[0];
  return `oklch(72% 0.11 ${hue} / ${alpha})`;
}

/**
 * Opacity for a node given its relation to the selection.
 *
 * Dimming rather than hiding: a neighbour you cannot see is a neighbour you
 * cannot click, and losing the shape of the surrounding graph is exactly what
 * makes "where am I" hard to answer after a click.
 */
export function nodeOpacity(relation: Relation, hasSelection: boolean): number {
  if (!hasSelection) return 1;
  return relation === "none" ? 0.22 : 1;
}

export function edgeOpacity(relation: Relation, hasSelection: boolean): number {
  if (!hasSelection) return 0.32;
  return relation === "none" ? 0.06 : 0.85;
}

/**
 * Edge stroke, keyed by what the edge *means* rather than by decoration.
 *
 * A dashed `type-only` line is not a style choice: those edges vanish at build
 * time, so drawing them exactly like a runtime import would misstate what
 * depends on what. `dynamic-import` is dotted for the same reason — it is a
 * code-splitting boundary, and the point where a bundle stops.
 */
export function edgeDash(kind: EdgeKind): string | undefined {
  switch (kind) {
    case "type-only":
      return "5 4";
    case "dynamic-import":
      return "2 5";
    case "server-action":
      return "9 3 2 3";
    default:
      return undefined;
  }
}

export function edgeStroke(relation: Relation): string {
  switch (relation) {
    // Outgoing and incoming get different colours so a selected node's "needs"
    // and "needed by" are separable at a glance rather than by tracing arrows.
    case "imports":
      return "oklch(76% 0.13 165)";
    case "importedBy":
      return "oklch(72% 0.13 25)";
    default:
      return "oklch(70% 0.02 265)";
  }
}

/**
 * Node box height is set by the layout; the label has to fit whatever it gets.
 *
 * Truncation happens here rather than in CSS because SVG has no `text-overflow`
 * and a `<text>` that overflows its box does not clip, it just draws over the
 * neighbour.
 */
export function truncate(text: string, width: number, charWidth = 7.1): string {
  const room = Math.floor((width - 20) / charWidth);
  if (room >= text.length) return text;
  if (room <= 1) return "…";
  return `${text.slice(0, room - 1)}…`;
}
