/**
 * Shared helpers for the Stamp Rally card canvas (admin editor + public view).
 *
 * A stamp/prize is positioned by a {@link Placement}: x/y/width/height as
 * percentages of the card image's box and rotation in degrees. The same CSS is used
 * to render an item in the read-only canvas, the interactive editor, and the public
 * card, so the style computation lives here in one place.
 */
import type { CSSProperties } from 'vue'
import type { StampType } from '@/types/api'
import type { Placement } from '@/api/client'

/** Absolute-position style for an item at the given placement (rotated about its center). */
export function placementStyle(p: Placement): CSSProperties {
  return {
    left: `${p.x}%`,
    top: `${p.y}%`,
    width: `${p.width}%`,
    height: `${p.height}%`,
    transform: `rotate(${p.rotation}deg)`,
    transformOrigin: 'center center',
  }
}

/**
 * The side of the square every placeholder on a card is drawn at, as a share of the
 * card's width. A rally that sets a placeholder size uses it (`size`, % of the width);
 * otherwise it is the largest square that fits inside the smallest slot, stamps and
 * prizes alike, so every placeholder is the same size and none spills out of its slot.
 *
 * `aspect` is the card's height over its width, which turns a slot's height (a share
 * of the card's height) into a share of its width. 0, before the card has loaded,
 * gives 0: nothing is drawn until the card is there to measure.
 */
export function placeholderSide(placements: Placement[], aspect: number, size = 0): number {
  if (size > 0) {
    return size
  }
  if (!(aspect > 0) || !placements.length) {
    return 0
  }
  return Math.max(0, Math.min(...placements.map((p) => Math.min(p.width, p.height * aspect))))
}

/**
 * Style for a placeholder: a square of the given side (see {@link placeholderSide}),
 * centered on its slot and upright, so a row of them lines up whatever each slot's
 * own shape and angle.
 */
export function placeholderStyle(p: Placement, side: number): CSSProperties {
  return {
    left: `${p.x + p.width / 2}%`,
    top: `${p.y + p.height / 2}%`,
    width: `${side}%`,
    aspectRatio: '1',
    transform: 'translate(-50%, -50%)',
  }
}

/**
 * Display name for a stamp's stall, matching the server's `StampRallyStamp.stall`:
 * the first non-blank of the map occupant's stall name, then the affiliate, then
 * the venue's own default.
 *
 * The stall name has to come first. A rally linked to a festival map takes its
 * stamps from PITCH OCCUPANTS, and the server joins that occupant's name - so
 * naming a map-linked stamp by its affiliate would show the partner behind the
 * booth rather than the booth, and "Senpan Tea House" for any occupant with no
 * affiliate at all, which is exactly the case a festival map exists to describe.
 */
export function stallName(stallNameValue: string, affiliateName = ''): string {
  return stallNameValue.trim() || affiliateName.trim() || 'Senpan Tea House'
}

/**
 * The stamp types, in picker order. Anything unrecognized (including the empty
 * value) reads as a food stamp, matching the server's normalization.
 */
export const STAMP_TYPES: { value: StampType; label: string }[] = [
  { value: 'food', label: 'Food Stamp' },
  { value: 'game', label: 'Game Stamp' },
]

/** Label for a stamp type ("Food Stamp" / "Game Stamp"). */
export function stampTypeLabel(type: string): string {
  return type === 'game' ? 'Game Stamp' : 'Food Stamp'
}

/** Short label for a stamp type, for tables and badges ("Food" / "Game"). */
export function stampTypeShort(type: string): string {
  return type === 'game' ? 'Game' : 'Food'
}
