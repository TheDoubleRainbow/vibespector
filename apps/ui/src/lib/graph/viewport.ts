export interface Camera {
  /** Screen-space translation applied after scaling. */
  x: number;
  y: number;
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect extends Point, Size {}

/**
 * Zoom limits.
 *
 * The floor is not arbitrary: below roughly a fifth of natural size a node box
 * is two pixels tall and the whole view degrades into noise that still costs a
 * full render. The ceiling exists so a double-click on a lone node in an empty
 * project does not zoom to a wall of colour.
 */
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 2.5;

export const IDENTITY: Camera = { x: 0, y: 0, scale: 1 };

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** World → screen. The SVG group carries `translate(x, y) scale(scale)`. */
export function toScreen(camera: Camera, point: Point): Point {
  return { x: point.x * camera.scale + camera.x, y: point.y * camera.scale + camera.y };
}

export function toWorld(camera: Camera, point: Point): Point {
  return { x: (point.x - camera.x) / camera.scale, y: (point.y - camera.y) / camera.scale };
}

/**
 * The camera that shows all of `rect` inside `size`.
 *
 * Capped at 1 rather than filling the viewport, because a four-file project
 * blown up to fill a 4K monitor reads as a mistake. Under-filling is the honest
 * picture: a small graph is small.
 *
 * Takes an arbitrary rectangle, not just an extent from the origin, because the
 * thing usually worth framing is not the whole layout — it is the handful of
 * nodes a filter left behind, sitting wherever in the graph they happened to be.
 */
export function fitRect(rect: Rect, size: Size, padding = 56): Camera {
  if (rect.width <= 0 || rect.height <= 0 || size.width <= 0 || size.height <= 0) {
    return IDENTITY;
  }

  const scale = clampScale(
    Math.min(
      1,
      (size.width - padding * 2) / rect.width,
      (size.height - padding * 2) / rect.height,
    ),
  );

  return {
    scale,
    x: (size.width - rect.width * scale) / 2 - rect.x * scale,
    y: (size.height - rect.height * scale) / 2 - rect.y * scale,
  };
}

/** Centres `target` without changing zoom — used when a selection arrives. */
export function centerOn(camera: Camera, target: Point, size: Size): Camera {
  return {
    scale: camera.scale,
    x: size.width / 2 - target.x * camera.scale,
    y: size.height / 2 - target.y * camera.scale,
  };
}

/**
 * Zooms about a fixed screen point.
 *
 * Keeping the world point under the cursor pinned is the difference between
 * zooming and being teleported: without it, every wheel notch has to be undone
 * by a pan, which is how a graph UI ends up feeling like it is fighting back.
 */
export function zoomAt(camera: Camera, at: Point, factor: number): Camera {
  const scale = clampScale(camera.scale * factor);
  const ratio = scale / camera.scale;
  return {
    scale,
    x: at.x - (at.x - camera.x) * ratio,
    y: at.y - (at.y - camera.y) * ratio,
  };
}

export function pan(camera: Camera, dx: number, dy: number): Camera {
  return { scale: camera.scale, x: camera.x + dx, y: camera.y + dy };
}

/** The world rectangle currently on screen, grown by `margin` world units. */
export function visibleWorld(camera: Camera, size: Size, margin = 0): Rect {
  const topLeft = toWorld(camera, { x: 0, y: 0 });
  const bottomRight = toWorld(camera, { x: size.width, y: size.height });
  return {
    x: topLeft.x - margin,
    y: topLeft.y - margin,
    width: bottomRight.x - topLeft.x + margin * 2,
    height: bottomRight.y - topLeft.y + margin * 2,
  };
}

/** True when `box` sits wholly inside `rect`. */
export function contains(rect: Rect, box: Rect): boolean {
  return (
    box.x >= rect.x &&
    box.y >= rect.y &&
    box.x + box.width <= rect.x + rect.width &&
    box.y + box.height <= rect.y + rect.height
  );
}

export function intersects(box: Rect, rect: Rect): boolean {
  return (
    box.x < rect.x + rect.width &&
    box.x + box.width > rect.x &&
    box.y < rect.y + rect.height &&
    box.y + box.height > rect.y
  );
}

/**
 * Drops whatever is off screen.
 *
 * The browser will happily skip painting an off-screen `<rect>`, but it will not
 * skip creating the element, laying it out, or diffing it on the next update.
 * At a few thousand nodes that cost is the entire frame budget, and it is paid
 * on every pan — so the culling has to happen before the DOM, not inside it.
 */
export function cull<T extends { x: number; y: number; width: number; height: number }>(
  items: readonly T[],
  rect: Rect,
): T[] {
  return items.filter((item) => intersects(item, rect));
}
