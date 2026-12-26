<script setup lang="ts">
/**
 * Account registration. This page is intentionally NOT linked anywhere in the
 * UI - an admin shares the /admin/register URL directly. New accounts are
 * created inactive and cannot log in until an admin activates them, so an
 * unsolicited signup is harmless.
 */
import { onMounted, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import {
  KitAlert,
  KitButton,
  KitFormField,
  KitTextField,
  KitTurnstileWidget,
} from '@jwill89/shared-components-vue'
import { api, unwrap } from '@/api/client'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()

const username = ref('')
const password = ref('')
const confirm = ref('')
/** Server confirmation message shown after a successful registration. */
const done = ref('')
/** Client-side validation message (mismatched/short password). */
const localError = ref('')

// Cloudflare Turnstile bot check (same as login). Empty site key = disabled.
const turnstileSiteKey = ref('')
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('turnstile')

onMounted(async () => {
  try {
    turnstileSiteKey.value = (await unwrap(api.GET('/config'))).turnstileSiteKey
  } catch {
    turnstileSiteKey.value = ''
  }
})

async function submit(): Promise<void> {
  localError.value = ''
  const name = username.value.trim()
  if (!name) {
    localError.value = 'Username is required.'
    return
  }
  if (password.value.length < 8) {
    localError.value = 'Password must be at least 8 characters.'
    return
  }
  if (password.value !== confirm.value) {
    localError.value = 'Passwords do not match.'
    return
  }
  if (turnstileSiteKey.value && !turnstileToken.value) {
    localError.value = 'Please complete the “I’m not a robot” check.'
    return
  }
  const message = await auth.register(name, password.value, turnstileToken.value || undefined)
  password.value = ''
  confirm.value = ''
  if (message) {
    done.value = message
    return
  }
  // Failure -> re-issue a fresh single-use token for the next attempt.
  turnstileToken.value = ''
  turnstile.value?.reset()
}

function goLogin(): void {
  void router.push({ name: 'admin-login' })
}
</script>

<template>
  <div class="admin-login">
    <div class="box">
      <h1><font-awesome-icon :icon="['fad', 'user-plus']" /> Create Account</h1>

      <template v-if="done">
        <p class="success-msg">{{ done }}</p>
        <div class="btns">
          <KitButton variant="primary" @click="goLogin">Go to Sign In</KitButton>
        </div>
      </template>

      <template v-else>
        <p>Choose a username and password</p>
        <form class="login-form form-stack" autocomplete="off" @submit.prevent="submit">
          <KitFormField id="reg-username" v-slot="field" label="Username">
            <KitTextField v-bind="field" v-model="username" autocomplete="username" />
          </KitFormField>
          <KitFormField
            id="reg-password"
            v-slot="field"
            label="Password"
            hint="At least 8 characters."
          >
            <KitTextField
              v-bind="field"
              v-model="password"
              type="password"
              autocomplete="new-password"
            />
          </KitFormField>
          <KitFormField id="reg-confirm" v-slot="field" label="Confirm password">
            <KitTextField
              v-bind="field"
              v-model="confirm"
              type="password"
              autocomplete="new-password"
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
            <KitButton :disabled="auth.loggingIn" @click="goLogin"> Back </KitButton>
            <KitButton
              type="submit"
              variant="primary"
              :loading="auth.loggingIn"
              :disabled="auth.loggingIn || (!!turnstileSiteKey && !turnstileToken)"
            >
              Create Account
            </KitButton>
          </div>
        </form>
        <KitAlert v-if="localError" tone="error" live>{{ localError }}</KitAlert>
        <KitAlert v-else-if="auth.authError" tone="error" live>{{ auth.authError }}</KitAlert>
      </template>
    </div>
  </div>
</template>

<style scoped>
.success-msg {
  color: var(--highlight);
  font-size: 0.9rem;
  margin-bottom: 20px;
}
</style>
