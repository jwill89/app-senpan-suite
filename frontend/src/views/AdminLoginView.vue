<script setup lang="ts">
/**
 * Admin login. On success navigates to the post-login destination (the
 * `redirect` query param if present, else the admin dashboard). The admin's
 * initial data load happens in AdminView when the dashboard mounts.
 *
 * Signing in with Discord leaves the page for Discord and comes back through the
 * server, which lands on the destination itself, or back here with `?error=`.
 */
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  KitAlert,
  KitButton,
  KitFormField,
  KitTextField,
  KitTurnstileWidget,
} from '@jwill89/shared-components-vue'
import { api, unwrap } from '@/api/client'
import { passkeysSupported } from '@/lib/passkeys'
import { discordSignInError, discordStartUrl } from '@/lib/discordSignIn'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const username = ref('')
const password = ref('')

/**
 * A `?redirect=` value is only safe to navigate to when it's a same-origin path:
 * a single leading slash, not a protocol-relative `//host` and not a `scheme:`
 * URL (which could bounce the just-authenticated admin to an attacker's site).
 * Anything else falls back to the admin dashboard.
 */
function safeRedirect(value: unknown): string {
  return typeof value === 'string' && /^\/(?!\/)/.test(value) ? value : '/admin'
}

// Cloudflare Turnstile bot check. The site key (empty = disabled) comes from the
// backend; when present, the widget renders and a token is required to log in.
const turnstileSiteKey = ref('')
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('turnstile')

/** Whether the server has Discord sign-in set up (from GET /config). */
const discordSignIn = ref(false)

/** Why a Discord sign-in sent the browser back here; a sign-in tried since wins. */
const shownError = computed(() => auth.authError || discordSignInError(route.query.error))

onMounted(async () => {
  try {
    const config = await unwrap(api.GET('/config'))
    turnstileSiteKey.value = config.turnstileSiteKey
    discordSignIn.value = config.discordSignIn
  } catch {
    turnstileSiteKey.value = '' // config probe failed -> behave as if disabled
  }
})

async function submit(): Promise<void> {
  // When the bot check is enabled, require a completed challenge first.
  if (turnstileSiteKey.value && !turnstileToken.value) {
    auth.authError = 'Please complete the “I’m not a robot” check.'
    return
  }
  const name = username.value.trim()
  const pw = password.value
  password.value = ''
  const ok = await auth.login(name, pw, turnstileToken.value || undefined)
  if (ok) {
    // Only honor a same-origin redirect path; otherwise land on /admin, where the
    // router guard forwards to the first page this account may access (admins ->
    // the game tab, others -> their first permitted page).
    void router.push(safeRedirect(route.query.redirect))
    return
  }
  // Turnstile tokens are single-use - re-issue one for the next attempt.
  turnstileToken.value = ''
  turnstile.value?.reset()
}

/** Sign in with a passkey (usernameless). Navigates on success like a password login. */
async function passkeyLogin(): Promise<void> {
  const ok = await auth.loginWithPasskey()
  if (ok) {
    void router.push(safeRedirect(route.query.redirect))
  }
}

/** Leaves for Discord; the server brings the browser back signed in, or here with a reason. */
function discordLogin(): void {
  const next = typeof route.query.redirect === 'string' ? safeRedirect(route.query.redirect) : ''
  window.location.assign(discordStartUrl(next))
}

function goHome(): void {
  void router.push({ name: 'home' })
}
</script>

<template>
  <div class="admin-login">
    <div class="box">
      <h1><font-awesome-icon :icon="['fad', 'lock']" /> Sign In</h1>
      <p>Enter your username and password</p>
      <form class="login-form form-stack" autocomplete="off" @submit.prevent="submit">
        <KitFormField id="login-username" v-slot="field" label="Username">
          <KitTextField v-bind="field" v-model="username" autocomplete="username" />
        </KitFormField>
        <KitFormField id="login-password" v-slot="field" label="Password">
          <KitTextField
            v-bind="field"
            v-model="password"
            type="password"
            autocomplete="current-password"
          />
        </KitFormField>
        <!-- Cloudflare Turnstile bot check (only when a site key is configured). -->
        <KitTurnstileWidget
          v-if="turnstileSiteKey"
          ref="turnstile"
          v-model="turnstileToken"
          :site-key="turnstileSiteKey"
        />
        <div class="btns">
          <KitButton :disabled="auth.loggingIn" @click="goHome"> Back </KitButton>
          <KitButton
            type="submit"
            variant="primary"
            :loading="auth.loggingIn"
            :disabled="auth.loggingIn || (!!turnstileSiteKey && !turnstileToken)"
          >
            Login
          </KitButton>
        </div>
      </form>
      <template v-if="passkeysSupported() || discordSignIn">
        <div class="login-or"><span>or</span></div>
        <div class="login-alternatives">
          <KitButton
            v-if="discordSignIn"
            class="w-full"
            :disabled="auth.loggingIn"
            @click="discordLogin"
          >
            <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template> Sign in with
            Discord
          </KitButton>
          <KitButton
            v-if="passkeysSupported()"
            class="w-full"
            :disabled="auth.loggingIn"
            @click="passkeyLogin"
          >
            <template #icon><font-awesome-icon :icon="['fad', 'user-key']" /></template> Sign in
            with a passkey
          </KitButton>
        </div>
      </template>
      <KitAlert v-if="shownError" tone="error" live>{{ shownError }}</KitAlert>
    </div>
  </div>
</template>

<style scoped>
.login-or {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 16px 0;
  color: var(--text-muted);
  font-size: 0.85rem;
}

.login-or::before,
.login-or::after {
  content: '';
  flex: 1;
  height: 1px;
  background: color-mix(in srgb, var(--text) 15%, transparent);
}

.login-alternatives {
  display: grid;
  gap: 10px;
}
</style>
