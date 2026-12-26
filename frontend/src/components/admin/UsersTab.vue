<script setup lang="ts">
/**
 * Admin Users tab (System section) - manages accounts and their per-page
 * permissions. Lists accounts in a table with each one's status and role and
 * the Discord account each signs in with, and per-row actions to rename,
 * activate/deactivate, toggle admin, edit permissions, set a password, link or
 * unlink Discord, and delete.
 *
 * Discord links: "Discord Sign-up Link" makes a link for someone to make an
 * account with their Discord account; an account's Discord dialog makes a link
 * that links whoever opens it to that account. Each is shown once, when made.
 *
 * An owner (named in the server's config) is protected: its modify actions are
 * hidden here (it changes its own password via the topbar "Change Password"
 * dialog, and only it links its own Discord account), and the backend rejects any
 * such change too. An admin can't deactivate, demote or delete its own account
 * either, so those controls are off on its own row.
 */
import { computed, onMounted, ref } from 'vue'
import {
  KitAlert,
  KitButton,
  KitCheckboxGroup,
  KitDataTable,
  KitDialog,
  KitFormField,
  KitTextField,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { useUsersStore } from '@/stores/users'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { ADMIN_PERMISSIONS } from '@/lib/constants'
import { momentLabel } from '@/lib/datetime'
import type { DiscordAccount, DiscordInvite, User } from '@/api/client'
import { ACTIONS, momentColumn } from '@/lib/tables'

const users = useUsersStore()
const ui = useUiStore()
const auth = useAuthStore()

/** Absolute URL of the hidden registration page (shared with new users). */
const registrationUrl = `${window.location.origin}/admin/register`

/** Copies the registration link to the clipboard (falls back to a toast). */
async function copyRegistrationLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(registrationUrl)
    ui.notify('Registration link copied to clipboard', 'success')
  } catch {
    ui.notify(registrationUrl, 'info')
  }
}

/** Whether an account is the signed-in admin's own. */
function isSelf(u: User): boolean {
  return u.id === auth.user?.id
}

/** Whether an account's Discord dialog is offered: an owner's to itself only. */
function canManageDiscord(u: User): boolean {
  if (u.owner && !isSelf(u)) {
    return false
  }
  return users.discordSignIn || !!u.discord
}

/** An account's role as the table shows it. */
function roleLabel(u: User): string {
  if (u.owner) {
    return 'Owner'
  }
  return u.isAdmin ? 'Admin' : 'User'
}

/** A Discord account as the table shows it: its display name, then its username. */
function discordName(d: DiscordAccount): string {
  return d.displayName ? `${d.displayName} (@${d.username})` : `@${d.username}`
}

/** Admins first, then by username, until the table is sorted another way. */
const displayedUsers = computed(() =>
  [...users.users].sort(
    (a, b) => Number(b.isAdmin) - Number(a.isAdmin) || a.username.localeCompare(b.username),
  ),
)

/** Permission keys grouped by section, for the editor's checkbox layout. */
const permissionGroups = computed(() => {
  const groups: { section: string; options: { value: string; label: string }[] }[] = []
  for (const p of ADMIN_PERMISSIONS) {
    let group = groups.find((g) => g.section === p.section)
    if (!group) {
      group = { section: p.section, options: [] }
      groups.push(group)
    }
    group.options.push({ value: p.key, label: p.label })
  }
  return groups
})

/** Human summary of a user's access for the table cell. */
function permissionSummary(u: User): string {
  if (u.isAdmin) {
    return 'Full access (admin)'
  }
  if (!u.permissions.length) {
    return 'None'
  }
  return `${u.permissions.length} page${u.permissions.length === 1 ? '' : 's'}`
}

const userColumns: KitColumn<User>[] = [
  { key: 'username', label: 'Username', sortable: true, rowHeader: true },
  {
    key: 'discord',
    label: 'Discord',
    text: (u) => (u.discord ? discordName(u.discord) : 'Not linked'),
  },
  {
    key: 'status',
    label: 'Status',
    sortable: true,
    text: (u) => (u.isActive ? 'Active' : 'Inactive'),
  },
  { key: 'role', label: 'Role', sortable: true, text: roleLabel },
  { key: 'permissions', label: 'Permissions', text: permissionSummary },
  {
    ...momentColumn<User>('lastLogin', 'Last Login', (u) => u.lastLoginAt),
    text: (u) => momentLabel(u.lastLoginAt) || 'Never',
  },
  ACTIONS,
]

// -- Edit-user modal ----------------------------------------------------------
// One modal consolidates every per-account action (activate/deactivate, grant/
// revoke admin, page permissions, set password) so the table row needs only two
// buttons (Edit + Delete) instead of five. Changes are collected as a draft and
// applied together on Save (users.updateUser sends only what changed).
const editUserId = ref<number | null>(null)
const editUsername = ref('')
const editActive = ref(false)
const editAdmin = ref(false)
const permDraft = ref<string[]>([])
const editPassword = ref('')
const editConfirm = ref('')
const editError = ref('')
const savingUser = ref(false)

/** The account currently being edited (live from the store, for the title). */
const editUser = computed(() => users.users.find((u) => u.id === editUserId.value) ?? null)

/** Whether the account being edited is the signed-in admin's own, which it can't deactivate or demote. */
const editingSelf = computed(() => editUser.value !== null && isSelf(editUser.value))

function openEdit(u: User): void {
  editUserId.value = u.id
  editUsername.value = u.username
  editActive.value = u.isActive
  editAdmin.value = u.isAdmin
  permDraft.value = [...u.permissions]
  editPassword.value = ''
  editConfirm.value = ''
  editError.value = ''
}
function closeEdit(): void {
  editUserId.value = null
}
async function saveUser(): Promise<void> {
  editError.value = ''
  if (editUserId.value === null) {
    return
  }
  if (!editUsername.value.trim()) {
    editError.value = 'A username needs more than spaces.'
    return
  }
  // Password is optional; validate only when one is being set.
  if (editPassword.value || editConfirm.value) {
    if (editPassword.value.length < 8) {
      editError.value = 'Password must be at least 8 characters.'
      return
    }
    if (editPassword.value !== editConfirm.value) {
      editError.value = 'Passwords do not match.'
      return
    }
  }
  savingUser.value = true
  const ok = await users.updateUser(
    editUserId.value,
    {
      username: editUsername.value,
      isActive: editActive.value,
      isAdmin: editAdmin.value,
      permissions: permDraft.value,
    },
    editPassword.value || undefined,
  )
  savingUser.value = false
  if (ok) {
    editUserId.value = null
  }
}

// -- Discord dialog -----------------------------------------------------------
// With an account: the Discord account linked to it, a link that links one, and
// unlinking. Without: a link for someone to sign up with Discord. A link is shown
// once, when it is made; unlinking asks again inside the dialog.
const discordOpen = ref(false)
const discordUserId = ref<number | null>(null)
const madeLink = ref<DiscordInvite | null>(null)
const makingLink = ref(false)
const confirmUnlink = ref(false)
const unlinking = ref(false)

/** The account the dialog is for (live from the store), null for a sign-up link. */
const discordUser = computed(() =>
  discordUserId.value === null
    ? null
    : (users.users.find((u) => u.id === discordUserId.value) ?? null),
)

function openDiscord(u: User | null): void {
  discordUserId.value = u?.id ?? null
  madeLink.value = null
  confirmUnlink.value = false
  discordOpen.value = true
}

function closeDiscord(): void {
  discordOpen.value = false
}

async function makeLink(): Promise<void> {
  makingLink.value = true
  madeLink.value = await users.createDiscordInvite(discordUserId.value ?? undefined)
  makingLink.value = false
}

async function copyLink(): Promise<void> {
  if (!madeLink.value) {
    return
  }
  try {
    await navigator.clipboard.writeText(madeLink.value.url)
    ui.notify('Link copied to clipboard', 'success')
  } catch {
    ui.notify('Copy the link from the box', 'info')
  }
}

async function unlink(): Promise<void> {
  if (discordUserId.value === null) {
    return
  }
  unlinking.value = true
  await users.unlinkDiscord(discordUserId.value)
  unlinking.value = false
  confirmUnlink.value = false
}

onMounted(() => {
  void users.loadUsers()
  void users.loadDiscordSignIn()
})
</script>

<template>
  <div class="tab-body">
    <AdminPanel title="Users" :icon="['fad', 'users-gear']">
      <template #actions>
        <KitButton
          size="small"
          title="Copy the hidden registration link to share with a new user"
          @click="copyRegistrationLink"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy Registration
          Link
        </KitButton>
        <KitButton
          v-if="users.discordSignIn"
          variant="primary"
          size="small"
          title="Make a one-time link for someone to sign up with their Discord account"
          @click="openDiscord(null)"
        >
          <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template> Discord
          Sign-up Link
        </KitButton>
      </template>

      <p class="text-muted text-xs mb-12">
        Accounts sign in with a username and password, a passkey, or a linked Discord account. New
        sign-ups via the shared registration link start <strong>inactive</strong> - activate one
        here and grant the pages it should access. A Discord sign-up link makes an active account
        with no pages until you grant them. Admins have full access to everything. An owner account,
        named in the server's config, can't be changed or deleted here.
      </p>

      <KitDataTable
        :rows="displayedUsers"
        :columns="userColumns"
        row-key="id"
        label="Users"
        searchable
        search-label="Search users"
        stack-below="54rem"
        :loading="users.loading"
        loading-label="Loading users..."
        empty-title="No accounts yet"
        no-match-title="No users match the search"
      >
        <template #cell-discord="{ row }">
          <span v-if="row.discord">
            <font-awesome-icon :icon="['fab', 'discord']" /> {{ discordName(row.discord) }}
          </span>
          <span v-else class="text-muted">Not linked</span>
        </template>
        <template #cell-status="{ row }">
          <StatusText :tone="row.isActive ? 'success' : 'neutral'">
            {{ row.isActive ? 'Active' : 'Inactive' }}
          </StatusText>
        </template>
        <template #cell-role="{ row }">
          <StatusText :tone="row.isAdmin ? 'info' : 'neutral'">{{ roleLabel(row) }}</StatusText>
        </template>
        <template #cell-permissions="{ row }">
          {{ permissionSummary(row) }}
        </template>
        <template #cell-lastLogin="{ row }">
          <MomentText :text="momentLabel(row.lastLoginAt) || 'Never'" />
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitButton
              v-if="canManageDiscord(row)"
              size="small"
              title="Link or unlink this account's Discord account"
              @click="openDiscord(row)"
            >
              <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template> Discord
            </KitButton>
            <template v-if="!row.owner">
              <KitButton size="small" title="Edit this account" @click="openEdit(row)">
                <template #icon><font-awesome-icon :icon="['fas', 'pen-to-square']" /></template>
                Edit
              </KitButton>
              <KitButton
                v-if="!isSelf(row)"
                variant="danger"
                size="small"
                title="Delete this account"
                @click="users.deleteUser(row.id, row.username)"
              >
                <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template> Delete
              </KitButton>
            </template>
          </div>
        </template>
      </KitDataTable>
    </AdminPanel>

    <!-- Edit user (account + permissions + password in one) -->
    <KitDialog
      v-if="editUser"
      open
      width="wide"
      :title="`Edit User: ${editUser.username}`"
      submit-label="Save Changes"
      :busy="savingUser"
      @submit="saveUser"
      @update:open="closeEdit"
    >
      <!-- Account -->
      <div class="edit-section">
        <KitFormField id="edit-username" v-slot="field" label="Username">
          <KitTextField v-bind="field" v-model="editUsername" maxlength="32" autocomplete="off" />
        </KitFormField>
        <div class="option-list">
          <OptionRow
            v-model="editActive"
            label="Account active"
            hint="Off, they can't sign in."
            :disabled="editingSelf"
          />
          <OptionRow
            v-model="editAdmin"
            label="Administrator"
            hint="Full access to every page."
            :disabled="editingSelf"
          />
        </div>
        <p v-if="editingSelf" class="text-muted text-xs mt-8">
          This is your own account: another admin can deactivate or demote it, but you can't.
        </p>
      </div>

      <!-- Page permissions -->
      <div class="edit-section">
        <h3 class="perm-group-title">Page permissions</h3>
        <p v-if="editAdmin" class="text-muted text-xs m-0">
          Admins have full access to every page - per-page permissions don't apply.
        </p>
        <div v-else class="perm-groups">
          <KitFormField
            v-for="group in permissionGroups"
            :key="group.section"
            v-slot="field"
            group
            :label="group.section"
          >
            <KitCheckboxGroup v-bind="field" v-model="permDraft" :options="group.options" />
          </KitFormField>
        </div>
      </div>

      <!-- Password (optional) -->
      <div class="edit-section">
        <h3 class="perm-group-title">Set a new password (optional)</h3>
        <p class="text-muted text-xs mb-12">
          It becomes this account's only way in: it is signed out everywhere, and its passkeys,
          Discord link and access token are removed. They can be added again afterwards.
        </p>
        <KitFormField id="edit-pw" v-slot="field" label="New password">
          <KitTextField
            v-bind="field"
            v-model="editPassword"
            type="password"
            autocomplete="new-password"
            placeholder="Leave blank to keep current"
          />
        </KitFormField>
        <KitFormField id="edit-pw-confirm" v-slot="field" label="Confirm password">
          <KitTextField
            v-bind="field"
            v-model="editConfirm"
            type="password"
            autocomplete="new-password"
          />
        </KitFormField>
      </div>

      <KitAlert v-if="editError" tone="error" live>{{ editError }}</KitAlert>
    </KitDialog>

    <!-- Discord: an account's link and unlink, or a sign-up link -->
    <KitDialog
      v-if="discordOpen"
      open
      :title="discordUser ? `Discord: ${discordUser.username}` : 'Sign Up with Discord'"
      @update:open="closeDiscord"
    >
      <!-- A link just made: shown this once. -->
      <template v-if="madeLink">
        <KitFormField
          id="discord-link"
          v-slot="field"
          label="The link - copy it now, it won't be shown again"
        >
          <KitTextField
            v-bind="field"
            :model-value="madeLink.url"
            readonly
            @focus="($event.target as HTMLInputElement).select()"
            ><template #button
              ><KitButton @click="copyLink">
                <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy
              </KitButton></template
            ></KitTextField
          >
        </KitFormField>
        <p class="text-muted text-xs mb-12">
          It works once, until {{ momentLabel(madeLink.expiresAt) }}. Whoever opens it
          {{ discordUser ? 'signs in to this account' : 'gets an account' }}, so send it only to the
          person it is for.
        </p>
      </template>

      <!-- An account: its Discord account, a link to link one, unlinking. -->
      <template v-else-if="discordUser">
        <p v-if="discordUser.discord" class="mb-12">
          Linked to <strong>{{ discordName(discordUser.discord) }}</strong> since
          {{ momentLabel(discordUser.discord.linkedAt) }}.
        </p>
        <p v-else class="text-muted mb-12">No Discord account is linked.</p>
        <p v-if="confirmUnlink && discordUser.discord" class="mb-12">
          Unlink <strong>{{ discordName(discordUser.discord) }}</strong>? This account will no
          longer sign in with Discord.
        </p>
        <p v-else-if="users.discordSignIn" class="text-muted text-xs mb-12">
          A link lets the person who uses this account link their Discord account to it and sign in
          with Discord. Whoever opens it is signed in to
          <strong>{{ discordUser.username }}</strong>, so send it only to them. It works once, for a
          day, and replaces a link made before.
        </p>
      </template>

      <!-- A sign-up link. -->
      <template v-else>
        <p class="text-muted mb-12">
          A link for someone to make an account with their Discord account and sign in with it. The
          account is active, named after their Discord username (rename it under Edit), with no
          pages until you grant them. The link works once, for a week, so send it only to the person
          it is for.
        </p>
      </template>

      <template #footer>
        <template v-if="madeLink">
          <KitButton variant="primary" @click="closeDiscord">Done</KitButton>
        </template>
        <template v-else-if="discordUser">
          <template v-if="confirmUnlink && discordUser.discord">
            <KitButton :disabled="unlinking" @click="confirmUnlink = false"> Keep It </KitButton>
            <KitButton variant="danger" :loading="unlinking" @click="unlink"> Unlink </KitButton>
          </template>
          <template v-else>
            <KitButton @click="closeDiscord">Close</KitButton>
            <KitButton v-if="discordUser.discord" variant="danger" @click="confirmUnlink = true">
              Unlink
            </KitButton>
            <KitButton
              v-if="users.discordSignIn"
              variant="primary"
              :loading="makingLink"
              @click="makeLink"
            >
              Make Link
            </KitButton>
          </template>
        </template>
        <template v-else>
          <KitButton @click="closeDiscord">Cancel</KitButton>
          <KitButton variant="primary" :loading="makingLink" @click="makeLink">
            Make Link
          </KitButton>
        </template>
      </template>
    </KitDialog>
  </div>
</template>

<style scoped>
/* Each section of the Edit-user modal, divided by a subtle rule. */
.edit-section {
  padding: 14px 0;
  border-top: 1px solid color-mix(in srgb, var(--text-muted) 22%, transparent);
}

.edit-section:first-of-type {
  border-top: none;
  padding-top: 8px;
}

.perm-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
  margin: 12px 0;
}

.perm-group-title {
  margin: 0 0 6px;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}
</style>
