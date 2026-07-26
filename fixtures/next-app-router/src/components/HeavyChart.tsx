"use client";

/**
 * Only ever reached through `await import()`. Must not be reported as unused,
 * and its edge must be marked as dynamic rather than a plain import.
 */
export function HeavyChart({ points }: { points: number[] }) {
  const max = Math.max(...points, 1);
  return (
    <svg viewBox={`0 0 ${points.length} ${max}`} role="img" aria-label="chart">
      {points.map((point, index) => (
        <rect key={index} x={index} y={max - point} width={1} height={point} />
      ))}
    </svg>
  );
}
