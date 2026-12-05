<script setup lang="ts">
/**
 * Read-only Stamp Rally card: the fully-designed card background image with the
 * earned stamp/prize art overlaid at each slot's %-based {@link Placement} (rotated
 * about its center). Used by the public participant view and the admin detail preview.
 *
 * The card image is the complete design - decorative frame, the "?"/empty slot
 * placeholders, the stall labels, and any prize panel are all part of it. This
 * component therefore only draws an item when it has an image to show (a collected
 * stamp, or a revealed prize): an item with no image renders nothing, letting the
 * card's own slot art show through. That turns the "empty" card into the "full" one
 * slot by slot.
 *
 * Cards whose slots aren't pre-marked supply the rally's not-stamped overlay for an
 * empty slot instead, marked `placeholder`. Every placeholder is drawn the same size,
 * a square centered on its slot and upright, whatever the slot's own shape: the
 * rally's placeholder size when it sets one, otherwise the largest square that fits
 * the smallest slot (see placeholderSide). Measuring that takes the card image's
 * proportions, so the placeholders appear once it has loaded.
 */
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import { assetUrl } from '@/lib/assets'
import { placementStyle, placeholderSide, placeholderStyle } from '@/lib/stampcard'
import type { Placement } from '@/api/client'

export interface CanvasItem {
  key: string | number
  /** Image to overlay; '' draws nothing (the card's own slot art shows through). */
  image: string
  placement: Placement
  /** The not-stamped overlay of an empty slot, drawn at the card's one placeholder size. */
  placeholder?: boolean
}

const props = defineProps<{
  /** Card background image path/URL ('' shows a neutral placeholder box). */
  cardImage: string
  items: CanvasItem[]
  /** The rally's placeholder size, % of the card's width; 0 or left out = fit the smallest slot. */
  placeholderSize?: number
}>()

/** The neutral box shown without a card image is 16:10. */
const EMPTY_ASPECT = 10 / 16

const bg = useTemplateRef<HTMLImageElement>('bg')
/** The card image's height over its width, once it has loaded; 0 before. */
const aspect = ref(0)

function measure(): void {
  const img = bg.value
  aspect.value = img?.naturalWidth ? img.naturalHeight / img.naturalWidth : 0
}

// A cached image may have loaded before the listener could hear it.
onMounted(() => {
  if (bg.value?.complete) {
    measure()
  }
})
watch(
  () => props.cardImage,
  () => {
    aspect.value = 0
  },
)

/** One side for every placeholder, from every slot, so it holds as stamps are collected. */
const side = computed(() =>
  placeholderSide(
    props.items.map((i) => i.placement),
    props.cardImage ? aspect.value : EMPTY_ASPECT,
    props.placeholderSize,
  ),
)

function itemStyle(item: CanvasItem) {
  return item.placeholder
    ? placeholderStyle(item.placement, side.value)
    : placementStyle(item.placement)
}
</script>

<template>
  <div class="stamp-card-canvas">
    <img
      v-if="cardImage"
      ref="bg"
      :src="assetUrl(cardImage)"
      class="stamp-card-canvas__bg"
      alt="Stamp card"
      @load="measure"
    />
    <div v-else class="stamp-card-canvas__bg stamp-card-canvas__bg--empty">
      <font-awesome-icon :icon="['fad', 'image']" />
    </div>
    <!-- Only items with art are drawn; empty slots fall through to the card design. -->
    <div
      v-for="item in items"
      v-show="item.image && (!item.placeholder || side > 0)"
      :key="item.key"
      class="stamp-card-canvas__item"
      :style="itemStyle(item)"
    >
      <img v-if="item.image" :src="assetUrl(item.image)" alt="" />
    </div>
  </div>
</template>

<style scoped>
.stamp-card-canvas {
  position: relative;
  width: 100%;

  /* Items are absolutely positioned in % of this box; the bg image sizes it. */
}

.stamp-card-canvas__bg {
  display: block;
  width: 100%;
  height: auto;
  border-radius: var(--radius);
}

.stamp-card-canvas__bg--empty {
  aspect-ratio: 16 / 10;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 2rem;
  color: var(--text-muted);
  background: var(--panel-raised-bg);
  border: 1px dashed var(--control-border);
}

.stamp-card-canvas__item {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
}

.stamp-card-canvas__item img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
</style>
