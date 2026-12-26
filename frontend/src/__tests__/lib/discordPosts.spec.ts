import { describe, expect, it } from 'vitest'
import {
  affiliatePost,
  announcementPost,
  bookItemPost,
  teaRoomPost,
  type DiscordPost,
} from '@/lib/discordPosts'
// The messages the server's own tests post (backend/internal/discord), so the two can't drift.
import fixture from '../../../../backend/internal/discord/testdata/posts.json'

const now = new Date(fixture.now)

const POSTS: Record<string, (input: never) => DiscordPost> = {
  teaRoom: (room: Parameters<typeof teaRoomPost>[0]) => teaRoomPost(room, fixture.site),
  affiliate: (item: Parameters<typeof affiliatePost>[0]) => affiliatePost(item, fixture.site, now),
  announcement: (form: Parameters<typeof announcementPost>[0]) =>
    announcementPost(form, fixture.roles, now),
  bookItem: (item: Parameters<typeof bookItemPost>[0]) => bookItemPost(item, "Yao's Comments"),
}

describe('discordPosts against the shared fixture', () => {
  for (const { name, kind, input, post } of fixture.cases) {
    it(name, () => {
      const { content, embed, components } = POSTS[kind]?.(input as never) ?? {}
      expect({
        ...(content ? { content } : {}),
        embeds: [embed],
        ...(components?.length ? { components } : {}),
      }).toEqual(post)
    })
  }
})
