/**
 * Motion primitives, taken from Apple's fluid-interface rules:
 * momentum projection, a rubber-banded edge, and a real spring.
 *
 * The spring integrates frame by frame from the *current* value, so it can be
 * re-targeted mid-flight and carries velocity through a reversal — no brick wall
 * between a drag and the animation that follows it.
 */

/** Where a flick would come to rest (Apple's exponential-decay projection). */
export function project(velocity: number, decelerationRate = 0.998): number {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Progressive resistance past an edge — soft boundaries, never a hard stop. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The live translateY of an element — never start a new animation from the target. */
export function readTranslateY(node: HTMLElement): number {
  const transform = getComputedStyle(node).transform;
  if (!transform || transform === 'none') return 0;
  const values = transform
    .slice(transform.indexOf('(') + 1, -1)
    .split(',')
    .map(Number);
  return values.length >= 6 ? values[5] : 0;
}

export type SpringOptions = {
  from: number;
  to: number;
  /** px/s — hand the gesture's release velocity straight through. */
  velocity?: number;
  /** 1 = critically damped (no overshoot); ~0.8 only when a flick preceded it. */
  damping?: number;
  /** Seconds to reach the target. Not a duration — the settle emerges from it. */
  response?: number;
  onFrame: (value: number) => void;
  onDone?: () => void;
};

/** Returns a cancel function. */
export function spring({
  from,
  to,
  velocity = 0,
  damping = 1,
  response = 0.32,
  onFrame,
  onDone,
}: SpringOptions): () => void {
  const omega = (2 * Math.PI) / response;
  const stiffness = omega * omega;
  const friction = 2 * damping * omega;

  let x = from;
  let v = velocity;
  let last = performance.now();
  let frame = 0;

  const step = (now: number) => {
    const elapsed = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    // Sub-stepped semi-implicit Euler: stable at any frame rate.
    const sub = 8;
    const h = elapsed / sub;
    for (let i = 0; i < sub; i += 1) {
      v += (-stiffness * (x - to) - friction * v) * h;
      x += v * h;
    }
    if (Math.abs(x - to) < 0.4 && Math.abs(v) < 4) {
      onFrame(to);
      onDone?.();
      return;
    }
    onFrame(x);
    frame = requestAnimationFrame(step);
  };

  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
