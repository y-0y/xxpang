const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

/** Animation duration that honors the system's reduced-motion preference. */
export function motion(ms: number): number {
  return reduced?.matches ? 0 : ms
}
