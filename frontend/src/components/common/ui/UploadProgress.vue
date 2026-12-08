<script setup lang="ts">
/**
 * How far an upload has got: a bar and a label beside it ("Uploading 42%"). A large
 * file over a slow line takes a while, so a real share beats a spinner that looks hung.
 * The Images page and the MCDF upload page show one.
 */
withDefaults(
  defineProps<{
    /** 0 to 100; below 0 while the share isn't known yet. */
    percent: number
    label: string
    /** Every byte is sent and the server is still saving: the full bar pulses. */
    processing?: boolean
    /** The progress bar's accessible name. */
    ariaLabel?: string
  }>(),
  { processing: false, ariaLabel: 'Upload progress' },
)
</script>

<template>
  <div
    class="upload-progress"
    role="progressbar"
    :aria-label="ariaLabel"
    :aria-valuenow="percent < 0 ? undefined : Math.round(percent)"
    :aria-valuetext="label"
    aria-valuemin="0"
    aria-valuemax="100"
  >
    <div class="upload-progress__track">
      <div
        class="upload-progress__bar"
        :class="{ 'is-processing': processing }"
        :style="{ width: `${Math.max(0, Math.min(100, percent))}%` }"
      ></div>
    </div>
    <span class="upload-progress__label">{{ label }}</span>
  </div>
</template>
