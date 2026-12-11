export interface Rgb {
  r: number
  g: number
  b: number
}

export function parseHex(hex: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) throw new Error(`Invalid color: ${hex}`)
  const n = Number.parseInt(match[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

export function toHex({ r, g, b }: Rgb): string {
  const channel = (c: number) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')
  return `#${channel(r)}${channel(g)}${channel(b)}`
}

/** Blends `color` over `base`; amount 0 returns base, 1 returns color. */
export function mix(color: string, base: string, amount: number): string {
  const a = parseHex(color)
  const b = parseHex(base)
  return toHex({
    r: b.r + (a.r - b.r) * amount,
    g: b.g + (a.g - b.g) * amount,
    b: b.b + (a.b - b.b) * amount
  })
}

export function withAlpha(color: string, alpha: number): string {
  const { r, g, b } = parseHex(color)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function relativeLuminance(color: string): number {
  const { r, g, b } = parseHex(color)
  const channel = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG contrast ratio between two opaque colors (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export function readableOn(background: string): string {
  return contrastRatio('#ffffff', background) >= contrastRatio('#111111', background) ? '#ffffff' : '#111111'
}

/** OKLab coordinates [L, a, b] of an opaque color. */
export function oklab(color: string): [number, number, number] {
  const { r, g, b } = parseHex(color)
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const [lr, lg, lb] = [lin(r), lin(g), lin(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

/** OKLCH chroma of a color: 0 for grays, about 0.26 for pure red. */
export function oklchChroma(color: string): number {
  const [, a, b] = oklab(color)
  return Math.hypot(a, b)
}

/** Perceptual distance between two colors (OKLab ΔE; 0 to about 1). */
export function oklabDistance(x: string, y: string): number {
  const [l1, a1, b1] = oklab(x)
  const [l2, a2, b2] = oklab(y)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}
