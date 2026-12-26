<script setup lang="ts">
/**
 * Site footer shown on the public (non-admin) pages - credits + external links,
 * plus a mobile-only "Install App" link that adds the PWA to the home screen.
 */
import { KitButton } from '@jwill89/shared-components-vue'
import ThemePicker from '@/components/common/ThemePicker.vue'
import { usePwaInstall } from '@/composables/usePwaInstall'
import { useUiStore } from '@/stores/ui'

const { showInstall, canPrompt, needsIosInstructions, promptInstall } = usePwaInstall()
const ui = useUiStore()

/**
 * Installs the PWA. On Chromium with a captured prompt we fire the native
 * dialog; otherwise we surface manual steps - iOS uses the Share sheet, while
 * other browsers without `beforeinstallprompt` (Vivaldi, Firefox, ...) install
 * from their own menu.
 */
async function onInstall(): Promise<void> {
  if (canPrompt.value) {
    const outcome = await promptInstall()
    if (outcome === 'accepted') {
      ui.notify('Installing - check your home screen!', 'success')
    }
    return
  }
  if (needsIosInstructions.value) {
    ui.notify("To install: tap the Share button, then 'Add to Home Screen'.", 'info', 9000)
  } else {
    ui.notify(
      "To install: open your browser menu, then 'Install app' or 'Add to Home Screen'.",
      'info',
      9000,
    )
  }
}
</script>

<template>
  <footer class="app-footer">
    <!-- Per-browser theme picker (hidden unless the admin has published themes). -->
    <div class="app-footer__theme">
      <ThemePicker />
    </div>
    <p>
      Created for
      <a href="https://senpan.cafe" target="_blank" rel="noopener">Senpan Tea House</a>
      and
      <a href="https://atelieryao.crd.co/#home" target="_blank" rel="noopener">Atelier Yao</a>.
    </p>
    <p>
      Developed by
      <a href="https://xiv.mathdad.me" target="_blank" rel="noopener">MathDad</a>
    </p>
    <p v-if="showInstall" class="app-footer__install">
      <br />
      <KitButton size="small" @click="onInstall">
        <template #icon><font-awesome-icon :icon="['fas', 'download']" /></template>
        Install App
      </KitButton>
    </p>
  </footer>
</template>

<style scoped>
.app-footer__theme {
  display: flex;
  justify-content: center;
  margin-bottom: 10px;
}
</style>
