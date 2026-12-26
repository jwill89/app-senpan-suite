/** Reading a theme's colors as numbers, for the arithmetic that measures them. */
import type { Rgb } from '@jwill89/shared-components-vue/contrast'

/**
 * A CSS color as its red, green and blue, 0 to 255, or null where it is written in a way
 * this doesn't read (a name, a half-typed hex). Any alpha is left out: no pair of colors
 * that is measured has one.
 */
export function parseCssColor(input: string): Rgb | null {
  const css = input.trim()
  const hex = /^#([0-9a-f]{3,8})$/i.exec(css)?.[1]
  if (hex !== undefined) {
    const long = hex.length <= 4 ? hex.replace(/./g, '$&$&') : hex
    return long.length === 6 || long.length === 8
      ? [
          parseInt(long.slice(0, 2), 16),
          parseInt(long.slice(2, 4), 16),
          parseInt(long.slice(4, 6), 16),
        ]
      : null
  }
  const channels = /^rgba?\(([^)]+)\)$/i
    .exec(css)?.[1]
    ?.replace(/\//g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((part) => (part.endsWith('%') ? (parseFloat(part) / 100) * 255 : parseFloat(part)))
  const [r, g, b] = channels ?? []
  return r === undefined || g === undefined || b === undefined || [r, g, b].some(Number.isNaN)
    ? null
    : [r, g, b]
}

/** A CSS color as `#rrggbbaa`, the form the kit's color field takes; '' for one this doesn't read. */
export function toHexColor(input: string): string {
  const rgb = parseCssColor(input)
  if (!rgb) {
    return ''
  }
  const css = input.trim()
  const digits = /^#([0-9a-f]+)$/i.exec(css)?.[1] ?? ''
  const hexAlpha =
    digits.length === 8
      ? parseInt(digits.slice(6), 16) / 255
      : digits.length === 4
        ? parseInt(digits.slice(3).repeat(2), 16) / 255
        : 1
  const written = /^rgba\([^)]*[,/]\s*([\d.]+)(%?)\s*\)$/i.exec(css)
  const alpha = written ? Number(written[1]) / (written[2] ? 100 : 1) : hexAlpha
  return `#${[...rgb, alpha * 255]
    .map((n) =>
      Math.min(255, Math.max(0, Math.round(n)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}
