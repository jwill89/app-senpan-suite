/**
 * Application entry point.
 *
 * Creates the Vue app, installs Pinia + Vue Router, registers the global
 * <font-awesome-icon> component (icon set defined in lib/fontawesome.ts), and
 * mounts to #app.
 */
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import App from './App.vue'
import { router } from './router'
import './lib/fontawesome' // side-effect: registers the icon set in the FA library
import { setUnauthorizedHandler } from './lib/api'
import { useUiStore } from './stores/ui'
import { useAuthStore } from './stores/auth'

// Global app styles. Imported here (rather than linked statically from public/)
// so Vite content-hashes the emitted CSS for cache-busting. Vite injects the
// hashed <link> into <head>; the runtime custom-theme <style> (applyCustomCSS)
// is appended to <head> afterward, so theme overrides still cascade correctly.
// The layers' order comes first, then the component kit's stylesheet, then Senpan's own,
// so Senpan's classes win over the kit's wherever both dress one part.
import './assets/styles/layers.css'
import '@jwill89/shared-components-vue/style.css'
import './assets/app.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(router)
app.component('FontAwesomeIcon', FontAwesomeIcon)

// Surface otherwise-silent runtime errors as a toast (and keep logging them to
// the console) so failures are visible instead of leaving the UI half-rendered.
app.config.errorHandler = (err, _instance, info) => {
  console.error('[app error]', err, info)
  try {
    useUiStore().notify('Something went wrong. Please try again.', 'error')
  } catch {
    /* Pinia not ready / store unavailable - console log above is the fallback. */
  }
}

// Handle an unexpected 401 (expired/cleared admin session) in one place: clear
// the cached admin flag and, if we're in the admin area, bounce to the login
// page (preserving the destination) with a notice. The auth endpoints opt out
// of this via `skipAuthRedirect` so a bad-password login doesn't trigger it.
setUnauthorizedHandler(() => {
  const auth = useAuthStore()
  auth.clearSession()
  const current = router.currentRoute.value
  if (current.name !== 'admin-login') {
    useUiStore().notify('Your session has expired. Please log in again.', 'error')
    void router.push({ name: 'admin-login', query: { redirect: current.fullPath } })
  }
})

app.mount('#app')
