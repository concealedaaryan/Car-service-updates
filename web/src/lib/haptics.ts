/**
 * Haptics. Fire on the frame the thing actually happened — causality first,
 * then harmony (never let the visual and the buzz drift apart), and only where
 * it earns its place: a press, a message going out, a refusal.
 */
type Vibrator = { vibrate?: (pattern: number | number[]) => boolean };

function buzz(pattern: number | number[]) {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & Vibrator;
  try {
    nav.vibrate?.(pattern);
  } catch {
    /* the phone said no */
  }
}

/** The touch-down of a primary control. */
export const pressFeedback = () => buzz(8);

/** The update went out to the customer. */
export const successFeedback = () => buzz([14, 45, 22]);

/** Something was refused — a wrong PIN, a failed send. */
export const warningFeedback = () => buzz([20, 70, 20]);
