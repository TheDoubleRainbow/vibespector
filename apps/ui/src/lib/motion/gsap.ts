import { gsap } from "gsap";

/**
 * The one place GSAP is imported.
 *
 * Everything else in the app reaches motion through this module. That is worth a
 * file on its own for two reasons: the bundle only ever pulls in one copy of the
 * library and it stays inside the lazily-loaded graph chunk, and the
 * reduced-motion switch below cannot be forgotten at a call site, because there
 * is no call site that does not go through here.
 */
export { gsap };

export const EASE = "power2.out";

/**
 * Whether the reader has asked their system for less motion.
 *
 * Read on every call rather than cached at import. The setting is a switch
 * people flip mid-session — often precisely because something on screen is
 * moving too much — and a cached answer would mean the fix needs a reload.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A duration in seconds, collapsed to zero when reduced motion is on.
 *
 * Zero rather than skipping the tween: GSAP still applies the end values, so the
 * result is the same final frame reached instantly. Every animation in the app
 * therefore has exactly one reduced-motion code path — the one that already
 * works — instead of a second, untested branch that sets properties by hand.
 */
export function duration(seconds: number): number {
  return prefersReducedMotion() ? 0 : seconds;
}
