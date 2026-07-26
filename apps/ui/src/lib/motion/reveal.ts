import { EASE, duration, gsap } from "./gsap.js";

export interface RevealItem {
  element: Element;
  /** What the element belongs to — the folder, for the graph. */
  group: string;
}

export interface RevealOptions {
  /** Seconds between one folder starting and the next. */
  groupDelay?: number;
  /** Seconds between two nodes inside the same folder. */
  itemStagger?: number;
  /** Ceiling on the whole entrance, however many folders there are. */
  maxTotal?: number;
}

/**
 * Fades the graph in one folder at a time.
 *
 * The stagger is not decoration. A graph that appears all at once has to be read
 * from scratch; a graph that arrives in folder-sized groups spends its first
 * second telling you how the project is divided, which is the first thing you
 * wanted to know anyway. Grouping by folder rather than by position is what makes
 * that true — a left-to-right sweep animates the layout, not the codebase.
 *
 * The whole thing is capped, because on a large project a per-folder delay that
 * feels right for eight folders becomes a loading screen for eighty.
 */
export function revealByGroup(
  items: readonly RevealItem[],
  options: RevealOptions = {},
): gsap.core.Timeline | undefined {
  if (items.length === 0) return undefined;

  const { groupDelay = 0.07, itemStagger = 0.004, maxTotal = 1.1 } = options;

  const groups = new Map<string, Element[]>();
  for (const item of items) {
    const bucket = groups.get(item.group);
    if (bucket === undefined) groups.set(item.group, [item.element]);
    else bucket.push(item.element);
  }

  const ordered = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const spacing = Math.min(groupDelay, maxTotal / Math.max(1, ordered.length));

  const timeline = gsap.timeline();
  ordered.forEach(([, elements], index) => {
    timeline.from(
      elements,
      {
        opacity: 0,
        // GSAP resolves the origin of an SVG scale from the element's own bbox,
        // so this grows each node in place. Setting a CSS `transform-origin` to
        // "help" would be applied a second time by the browser and throw the
        // node across the canvas.
        scale: 0.86,
        duration: duration(0.4),
        ease: EASE,
        stagger: duration(itemStagger),
      },
      duration(index * spacing),
    );
  });

  return timeline;
}
