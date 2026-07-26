import { describe, expect, it } from "vitest";
import {
  MAX_SCALE,
  MIN_SCALE,
  centerOn,
  contains,
  cull,
  fitRect,
  pan,
  toScreen,
  toWorld,
  visibleWorld,
  zoomAt,
} from "./viewport.js";

const VIEWPORT = { width: 1000, height: 600 };

describe("fitRect", () => {
  it("centres the graph in the viewport", () => {
    const camera = fitRect({ x: 0, y: 0, width: 400, height: 200 }, VIEWPORT);
    expect(camera.scale).toBe(1);
    expect(camera.x).toBe(300);
    expect(camera.y).toBe(200);
  });

  it("shrinks a graph larger than the viewport until it fits", () => {
    const rect = { x: 0, y: 0, width: 4000, height: 1200 };
    const camera = fitRect(rect, VIEWPORT);

    const bottomRight = toScreen(camera, { x: rect.width, y: rect.height });
    expect(camera.x).toBeGreaterThanOrEqual(0);
    expect(bottomRight.x).toBeLessThanOrEqual(VIEWPORT.width);
    expect(bottomRight.y).toBeLessThanOrEqual(VIEWPORT.height);
  });

  it("never enlarges a small graph to fill the screen", () => {
    // A four-file project blown up to 4K reads as a rendering bug. Small graphs
    // are allowed to look small.
    expect(fitRect({ x: 0, y: 0, width: 40, height: 20 }, VIEWPORT).scale).toBe(1);
  });

  it("survives a viewport measured before layout", () => {
    const rect = { x: 0, y: 0, width: 100, height: 100 };
    expect(fitRect(rect, { width: 0, height: 0 }).scale).toBe(1);
  });

  it("centres a rectangle that does not start at the origin", () => {
    // The case that matters: a filter leaves four nodes somewhere in the middle
    // of a large layout, and framing the whole layout would show an empty screen.
    const rect = { x: 2400, y: 1500, width: 400, height: 200 };
    const camera = fitRect(rect, VIEWPORT);

    expect(toScreen(camera, { x: rect.x, y: rect.y })).toEqual({ x: 300, y: 200 });
    expect(toScreen(camera, { x: 2800, y: 1700 })).toEqual({ x: 700, y: 400 });
  });
});

describe("contains", () => {
  const rect = { x: 0, y: 0, width: 100, height: 100 };

  it("is true only when the box is wholly inside", () => {
    expect(contains(rect, { x: 10, y: 10, width: 20, height: 20 })).toBe(true);
    expect(contains(rect, { x: 90, y: 10, width: 20, height: 20 })).toBe(false);
    expect(contains(rect, { x: -1, y: 10, width: 20, height: 20 })).toBe(false);
  });
});

describe("zoomAt", () => {
  it("keeps the world point under the cursor pinned", () => {
    const camera = { x: 120, y: -40, scale: 0.8 };
    const cursor = { x: 640, y: 310 };
    const before = toWorld(camera, cursor);

    const after = toWorld(zoomAt(camera, cursor, 1.6), cursor);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("clamps at both ends of the zoom range", () => {
    const camera = { x: 0, y: 0, scale: 1 };
    expect(zoomAt(camera, { x: 0, y: 0 }, 100).scale).toBe(MAX_SCALE);
    expect(zoomAt(camera, { x: 0, y: 0 }, 0.001).scale).toBe(MIN_SCALE);
  });

  it("still pins the cursor when the zoom was clamped", () => {
    const camera = { x: 33, y: 17, scale: MAX_SCALE };
    const cursor = { x: 200, y: 100 };
    expect(zoomAt(camera, cursor, 4)).toEqual(camera);
  });
});

describe("centerOn", () => {
  it("puts the target in the middle at the current zoom", () => {
    const camera = { x: 0, y: 0, scale: 0.5 };
    const centred = centerOn(camera, { x: 800, y: 400 }, VIEWPORT);

    expect(centred.scale).toBe(0.5);
    expect(toScreen(centred, { x: 800, y: 400 })).toEqual({ x: 500, y: 300 });
  });
});

describe("pan and coordinates", () => {
  it("round-trips between world and screen", () => {
    const camera = pan({ x: 10, y: 20, scale: 1.25 }, -60, 15);
    const point = { x: 321, y: 654 };
    const back = toWorld(camera, toScreen(camera, point));

    expect(back.x).toBeCloseTo(point.x, 6);
    expect(back.y).toBeCloseTo(point.y, 6);
  });
});

describe("visibleWorld and cull", () => {
  const items = [
    { id: "on", x: 0, y: 0, width: 50, height: 50 },
    { id: "far", x: 5000, y: 5000, width: 50, height: 50 },
    { id: "edge", x: -40, y: 0, width: 50, height: 50 },
  ];

  it("keeps what overlaps the viewport, including partly", () => {
    const rect = visibleWorld({ x: 0, y: 0, scale: 1 }, VIEWPORT);
    expect(cull(items, rect).map((item) => item.id)).toEqual(["on", "edge"]);
  });

  it("keeps a margin of off-screen items so panning has something to reveal", () => {
    const rect = visibleWorld({ x: 0, y: 0, scale: 1 }, VIEWPORT, 6000);
    expect(cull(items, rect)).toHaveLength(3);
  });

  it("grows the world rectangle as the camera zooms out", () => {
    const near = visibleWorld({ x: 0, y: 0, scale: 2 }, VIEWPORT);
    const far = visibleWorld({ x: 0, y: 0, scale: 0.5 }, VIEWPORT);
    expect(far.width).toBeGreaterThan(near.width);
  });
});
