import type { Camera } from "../graph/viewport.js";
import { EASE, duration, gsap } from "./gsap.js";

export interface CameraTween {
  /** Stops the tween where it is. Safe to call more than once. */
  cancel(): void;
}

/**
 * Moves the camera from one position to another.
 *
 * The tween runs on a plain object and reports each frame back through `apply`,
 * rather than animating the SVG transform directly. That keeps the camera a
 * single piece of state the rest of the component reads — culling in particular
 * needs the *current* camera every frame, and it would get a stale one if GSAP
 * were writing to the DOM behind the state's back.
 *
 * Interpolating scale linearly is deliberate over anything fancier: across the
 * 0.2–2.5 range these tweens actually cover, the difference from a logarithmic
 * ramp is imperceptible, and linear is the one that cannot surprise you.
 */
export function tweenCamera(
  from: Camera,
  to: Camera,
  apply: (camera: Camera) => void,
  seconds = 0.55,
): CameraTween {
  const frame: Camera = { ...from };

  const tween = gsap.to(frame, {
    x: to.x,
    y: to.y,
    scale: to.scale,
    duration: duration(seconds),
    ease: EASE,
    // A fresh object per frame: handing out the same mutable one would let a
    // consumer keep a reference that changes under it.
    onUpdate: () => apply({ ...frame }),
    onComplete: () => apply({ ...to }),
  });

  return {
    cancel: () => {
      tween.kill();
    },
  };
}
