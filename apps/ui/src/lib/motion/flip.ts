import { Flip } from "gsap/Flip";
import { EASE, duration, gsap } from "./gsap.js";

gsap.registerPlugin(Flip);

export interface FlipHandle {
  /**
   * Animates from the recorded state to whatever the DOM says now.
   *
   * Call after the framework has applied the change. Safe to call when nothing
   * moved — Flip animates an empty set of differences, which is a no-op.
   */
  play(): void;
}

export interface FlipOptions {
  seconds?: number;
  /** Stagger between elements, so a large set arrives as a wave rather than a jump. */
  stagger?: number;
  /** Fade elements that appeared since the snapshot was taken. */
  fadeIn?: boolean;
  /** Fade elements that are about to disappear. */
  fadeOut?: boolean;
}

/**
 * Records where things are, so they can be animated to where they end up.
 *
 * FLIP — First, Last, Invert, Play — is the technique that makes a filter
 * legible instead of merely fast. Without it, narrowing a hundred modules to
 * four is a hard cut: the four survivors appear somewhere new and you have no
 * idea which of the hundred they were. With it, the survivors visibly *travel*
 * from where they were to where they are going, and the answer to "which ones
 * made it" is something you watched rather than something you have to work out.
 *
 * That is also why this is the one place in the app where GSAP writes transforms
 * the state does not own. Everywhere else, node positions come from the layout
 * in the snapshot and nothing competes for them; here the transform is
 * explicitly transient and Flip clears it at the end of the tween.
 *
 * Usage is two calls around the change:
 *
 * ```ts
 * const flip = captureFlip(elements);
 * // …let Svelte apply the new filter…
 * flip.play();
 * ```
 */
export function captureFlip(
  targets: Element[] | string,
  options: FlipOptions = {},
): FlipHandle {
  const state = Flip.getState(targets, { props: "opacity" });

  return {
    play(): void {
      const seconds = duration(options.seconds ?? 0.5);

      Flip.from(state, {
        duration: seconds,
        ease: EASE,
        // `absolute` is deliberately not set. It is a CSS-layout escape hatch
        // for elements that reflow, and these are SVG `<g>`s positioned by
        // transform — there is no layout for it to take them out of, and asking
        // for one only risks the plugin writing CSS positioning onto an element
        // that cannot use it.
        stagger: duration(options.stagger ?? 0.008),
        ...(options.fadeIn === false ? {} : { onEnter: fadeIn(seconds) }),
        ...(options.fadeOut === false ? {} : { onLeave: fadeOut(seconds) }),
      });
    },
  };
}

/**
 * Entering elements grow and fade in from where they will be.
 *
 * Not from off-screen: a node that was always in this part of the graph and has
 * only just passed the filter did not come from anywhere, and animating it in
 * from the edge would claim it did.
 */
function fadeIn(seconds: number) {
  return (elements: Element[]): gsap.core.Tween =>
    gsap.fromTo(
      elements,
      { opacity: 0, scale: 0.9 },
      { opacity: 1, scale: 1, duration: seconds, ease: EASE },
    );
}

function fadeOut(seconds: number) {
  return (elements: Element[]): gsap.core.Tween =>
    gsap.to(elements, { opacity: 0, scale: 0.9, duration: seconds, ease: EASE });
}

/**
 * Whether two sets of ids differ enough to be worth animating.
 *
 * A Flip that changes nothing still costs a full layout read of every target,
 * and on a large graph that is a dropped frame in exchange for no motion at
 * all. Typing one more character into a search box that narrows nothing should
 * cost nothing.
 */
export function worthFlipping(
  before: readonly string[],
  after: readonly string[],
): boolean {
  if (before.length !== after.length) return true;
  for (let index = 0; index < before.length; index += 1) {
    if (before[index] !== after[index]) return true;
  }
  return false;
}
