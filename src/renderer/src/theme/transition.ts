/**
 * Theme switches. The new colors are applied in one go; when animating, the
 * browser's View Transitions API cross-fades a snapshot of the old screen
 * over the new one on the GPU. (An earlier version transitioned the colors of
 * every element for 260 ms, which recomputed styles on each frame and made
 * the switch lag and stutter on long documents.)
 */
type ViewTransitionDocument = { startViewTransition?: (update: () => void) => unknown }

export function switchTheme(update: () => void, animate: boolean): void {
  const start = (document as ViewTransitionDocument).startViewTransition
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  if (animate && !reduced && typeof start === 'function') start.call(document, update)
  else update()
}
