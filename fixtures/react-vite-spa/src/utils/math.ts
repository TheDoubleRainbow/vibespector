/** Used by App. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Exported, never imported. */
export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}
