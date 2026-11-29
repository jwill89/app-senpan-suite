/**
 * The arithmetic behind `components/common/ImageLightbox.vue`, kept apart because
 * jsdom lays nothing out: where on a picture a click landed, so zooming in to
 * full size can bring that spot under the pointer.
 */

/** A box on screen: its top-left corner and size, as `getBoundingClientRect` gives. */
export interface ScreenRect {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Where `point` falls on a picture drawn into `box` with `object-fit: contain`,
 * as a share of the picture's width and height (0 to 1, a click in the bands
 * beside it taken as its nearest edge). `natural` is the picture's own size.
 * Null when there is nothing drawn to measure against.
 */
export function containedShare(
  box: ScreenRect,
  natural: { width: number; height: number },
  point: { x: number; y: number },
): { x: number; y: number } | null {
  if (box.width <= 0 || box.height <= 0 || natural.width <= 0 || natural.height <= 0) {
    return null
  }
  const scale = Math.min(box.width / natural.width, box.height / natural.height)
  const width = natural.width * scale
  const height = natural.height * scale
  const left = box.left + (box.width - width) / 2
  const top = box.top + (box.height - height) / 2
  const clamp = (n: number): number => Math.min(1, Math.max(0, n))
  return { x: clamp((point.x - left) / width), y: clamp((point.y - top) / height) }
}
