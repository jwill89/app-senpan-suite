<script setup lang="ts">
/**
 * Shown to a logged-in account that has no pages granted yet (active but with an
 * empty permission set). The router guard redirects here when there is no
 * permitted admin page to land on.
 */
import { useRouter } from 'vue-router'
import { KitButton } from '@jwill89/shared-components-vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()

async function signOut(): Promise<void> {
  await auth.logout()
  void router.push({ name: 'admin-login' })
}
</script>

<template>
  <div class="admin-login">
    <div class="box">
      <h1><font-awesome-icon :icon="['fad', 'lock']" /> No Access Yet</h1>
      <p>
        Your account is active, but an administrator hasn’t granted you access to any pages yet.
        Please check back later.
      </p>
      <div class="btns">
        <KitButton @click="signOut">Sign Out</KitButton>
      </div>
    </div>
  </div>
</template>
