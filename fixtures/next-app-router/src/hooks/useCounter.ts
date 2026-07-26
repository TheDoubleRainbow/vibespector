"use client";

import { useCallback, useState } from "react";

/** Minimal counter hook. Classified as `hook`, runtime `client`. */
export function useCounter(initial = 0) {
  const [count, setCount] = useState(initial);
  const increment = useCallback(() => setCount((value) => value + 1), []);
  return { count, increment };
}
