<script setup lang="ts">
/**
 * The last group of a form whose item is posted to Discord: the post, as Discord draws it, with
 * what is typed so far (lib/discordPosts.ts). Nothing in it is edited; it is what Send would post.
 */
import { computed } from 'vue'
import { KitDiscordMessagePreview, type KitDiscordRole } from '@jwill89/shared-components-vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import type { DiscordPost } from '@/lib/discordPosts'
import { useAppStore } from '@/stores/app'

const props = defineProps<{
  post: DiscordPost
  /** The roles a post may tag, by their Discord ids. */
  roles?: Record<string, KitDiscordRole>
}>()
const app = useAppStore()

const embeds = computed(() => [props.post.embed])
const names = computed(() => ({ roles: props.roles }))
</script>

<template>
  <FormSection
    title="Preview"
    description="The post as Discord draws it. Its name and picture there are the webhook's own."
  >
    <div class="discord-post">
      <KitDiscordMessagePreview
        :sender="app.settings.appTitle || 'Senpan App Suite'"
        :content="post.content"
        :embeds="embeds"
        :components="post.components"
        :names="names"
      />
    </div>
  </FormSection>
</template>
