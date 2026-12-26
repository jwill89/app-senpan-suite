/**
 * What the server posts to Discord for a tea room, an affiliate, an announcement or a reading
 * list's item, worked out from the form being filled in, so the form can show it.
 *
 * It mirrors the server's own (`Embed` in `backend/internal/{tearooms,affiliates}`, `Message` in
 * `announcements` and `ItemEmbed` in `bookclubs`, over the builder in `discord`): the two are held
 * together by `backend/internal/discord/testdata/posts.json`, which both sides' tests read. The
 * server also tidies the Markdown the site's older editor wrote, which is left out here.
 */
import {
  DISCORD_BUTTON_LIMITS,
  DISCORD_EMBED_LIMITS,
  type KitDiscordActionRow,
  type KitDiscordButtonEmoji,
  type KitDiscordEmbed,
  type KitDiscordEmbedField,
} from '@jwill89/shared-components-vue'
import { splitDetailParts } from './announcementDetails'
import { utcToWallClock, wallClockToUtc } from './wallClock'
import type { AffiliateForm } from '@/stores/affiliates'
import type { AnnouncementForm } from '@/stores/announcements'
import type { TeaRoomInput } from '@/api/client'

export interface DiscordPost {
  /** The words above the embed: who it tags. */
  content: string
  embed: KitDiscordEmbed
  components: KitDiscordActionRow[]
}

/** The stripe of an item with no color of its own. */
const BRAND = 0xe53170
/** A field's name must say something, and this says nothing. */
const NO_HEADING = '\u200B'
const TOO_LONG = 'Too long to post in full - see the site for the rest.'
const WEB = /^https?:\/\//i

/** As many characters as Discord takes, the last three an ellipsis where it was cut. */
function cut(text: string, most: number): string {
  const all = Array.from(text)
  return all.length <= most ? text : `${all.slice(0, most - 3).join('')}...`
}

const size = (text = ''): number => Array.from(text).length

/** An embed as the server's builder makes one: what is empty left out, and the rest cut to fit. */
function build(parts: {
  title: string
  description?: string
  color?: string
  fields: KitDiscordEmbedField[]
  thumbnail?: string
  image?: string
  footer?: string
}): KitDiscordEmbed {
  const embed: KitDiscordEmbed = {
    title: cut(parts.title.trim(), DISCORD_EMBED_LIMITS.title),
    color: BRAND,
  }
  const hex = /^#?([0-9a-f]{1,6})$/i.exec(parts.color?.trim() ?? '')?.[1]
  if (hex) {
    embed.color = Number.parseInt(hex, 16)
  }
  const description = cut((parts.description ?? '').trim(), DISCORD_EMBED_LIMITS.description)
  if (description) {
    embed.description = description
  }

  let used = size(embed.title) + size(description)
  const most = DISCORD_EMBED_LIMITS.total - size(TOO_LONG) - size(NO_HEADING)
  let dropped = false
  const fields: KitDiscordEmbedField[] = []
  for (const { name, value, inline } of parts.fields) {
    const text = cut(value.trim(), DISCORD_EMBED_LIMITS.fieldValue)
    if (!text) {
      continue
    }
    if (fields.length >= DISCORD_EMBED_LIMITS.fields || used + size(name) + size(text) > most) {
      dropped = true
      continue
    }
    used += size(name) + size(text)
    fields.push(inline ? { name, value: text, inline } : { name, value: text })
  }
  if (dropped && fields.length < DISCORD_EMBED_LIMITS.fields) {
    fields.push({ name: NO_HEADING, value: TOO_LONG })
  }
  if (fields.length) {
    embed.fields = fields
  }
  // Discord fetches a picture itself, so it takes only a whole address.
  for (const part of ['thumbnail', 'image'] as const) {
    const url = parts[part]?.trim() ?? ''
    if (WEB.test(url) && URL.canParse(url)) {
      embed[part] = { url: new URL(url).href }
    }
  }
  if (parts.footer?.trim()) {
    embed.footer = { text: parts.footer }
  }
  return embed
}

/** A library picture's address with the site in front, as Discord needs it. */
function onSite(path: string, site: string): string {
  const url = path.trim()
  return !url || WEB.test(url) ? url : `${site}/${url.replace(/^\//, '')}`
}

const unix = (moment: string): number => Math.floor(new Date(moment).getTime() / 1000)

const gil = (amount: number): string => amount.toLocaleString('en-US')

export function teaRoomPost(room: Omit<TeaRoomInput, 'lockedUntil'>, site: string): DiscordPost {
  const full = `${gil(room.costPerHalfHour)} gil`
  const half = `${gil(Math.trunc(room.costPerHalfHour / 2))} gil`
  return {
    content: '',
    embed: build({
      title: room.name,
      color: room.color,
      description: room.description,
      fields: [
        {
          name: '💰 Cost',
          value: room.discounted
            ? `~~${full}~~ **${half}**/half hour\n**Currently Discounted!**`
            : `${full}/half hour`,
          inline: true,
        },
        { name: '🔢 Room Number', value: room.roomNumber, inline: true },
        { name: '🚪 Status', value: room.open ? 'Open' : 'Closed', inline: true },
      ],
      footer: room.hashtags
        .split(/[\s,]+/)
        .map((tag) => tag.replace(/^#/, ''))
        .filter(Boolean)
        .map((tag) => `#${tag.charAt(0).toUpperCase()}${tag.slice(1)}`)
        .join(' '),
      image: onSite(room.image, site),
    }),
    components: [],
  }
}

/** A link as the server keeps it: one typed without its scheme is a web address. */
function webLink(link: string): string {
  const url = link.trim()
  return !url || WEB.test(url) ? url : `https://${url}`
}

export function affiliatePost(
  affiliate: Pick<
    AffiliateForm,
    | 'name'
    | 'location'
    | 'timezone'
    | 'hours'
    | 'details'
    | 'logo'
    | 'screenshot'
    | 'embedColor'
    | 'discordLink'
    | 'carrdLink'
  >,
  site: string,
  now = new Date(),
): DiscordPost {
  const zone = affiliate.timezone.trim() || 'UTC'
  // The date never shows, but today's keeps the zone's summer time right.
  const today = utcToWallClock(now.toISOString(), zone).slice(0, 10)
  const token = (time: string) => {
    const moment = time ? wallClockToUtc(`${today}T${time}`, zone) : ''
    return moment ? `<t:${String(unix(moment))}:t>` : ''
  }
  const hours = affiliate.hours
    .map((hour) => {
      const start = token(hour.start)
      const end = token(hour.end)
      const label = hour.label.trim()
      return start ? `${label ? `**${label}** - ` : ''}${start}${end ? ` - ${end}` : ''}` : ''
    })
    .filter(Boolean)
    .join('\n')
  const opens = (link: string) => (link.trim() ? `[Open Link](${webLink(link)})` : '')
  return {
    content: '',
    embed: build({
      title: affiliate.name,
      color: affiliate.embedColor,
      description: affiliate.details,
      fields: [
        { name: '📍 Location', value: affiliate.location },
        { name: '🕒 Open Times', value: hours },
        { name: '💬 Discord', value: opens(affiliate.discordLink), inline: true },
        { name: '🔗 Carrd', value: opens(affiliate.carrdLink), inline: true },
      ],
      thumbnail: onSite(affiliate.logo, site),
      image: onSite(affiliate.screenshot, site),
      footer: hours ? 'Times are displayed in your local time zone.' : '',
    }),
    components: [],
  }
}

/** An emoji as a button's object: a server's own token taken apart, or the character. */
function buttonEmoji(text: string): KitDiscordButtonEmoji | undefined {
  const emoji = text.trim()
  const own = /^<(a?):([^:]+):(.+)>$/.exec(emoji)
  if (own) {
    return { name: own[2], id: own[3], ...(own[1] ? { animated: true } : {}) }
  }
  return emoji && !emoji.startsWith('<') ? { name: emoji } : undefined
}

/** The day a time is on, counted in days of 24 hours whatever its zone's clock does. */
const dayOf = (local: string): number => Date.parse(`${local.slice(0, 10)}T00:00:00Z`)

export function announcementPost(
  form: Pick<
    AnnouncementForm,
    | 'title'
    | 'details'
    | 'image'
    | 'thumbnail'
    | 'color'
    | 'location'
    | 'startLocal'
    | 'endLocal'
    | 'startFormat'
    | 'endFormat'
    | 'dynamicDates'
    | 'timezone'
    | 'buttons'
    | 'mention'
  >,
  roles: readonly { id: number; roleId: string }[],
  now = new Date(),
): DiscordPost {
  let { startLocal: start, endLocal: end } = form
  if (form.dynamicDates && start) {
    // Moved to the day of the post, an end after midnight staying a day past the start.
    const today = utcToWallClock(now.toISOString(), form.timezone).slice(0, 10)
    if (end) {
      const last = new Date(dayOf(today) + dayOf(end) - dayOf(start))
      end = `${last.toISOString().slice(0, 10)}${end.slice(10)}`
    }
    start = `${today}${start.slice(10)}`
  }
  const startAt = wallClockToUtc(start, form.timezone)
  const endAt = wallClockToUtc(end, form.timezone)
  const until = endAt ? ` to <t:${String(unix(endAt))}:${form.endFormat}>` : ''
  const role = roles.find((r) => form.mention === `role:${String(r.id)}`)?.roleId
  const buttons = form.buttons
    .filter((button) => button.label.trim() && /^https?:\/\//.test(button.url.trim()))
    .slice(0, DISCORD_BUTTON_LIMITS.perRow)
    .map((button) => {
      const emoji = buttonEmoji(button.emoji)
      return {
        type: 2 as const,
        style: 5 as const,
        label: cut(button.label.trim(), DISCORD_BUTTON_LIMITS.label),
        url: button.url.trim(),
        ...(emoji ? { emoji } : {}),
      }
    })
  return {
    content: form.mention === 'everyone' ? '@everyone' : role ? `<@&${role}>` : '',
    embed: build({
      title: form.title,
      color: form.color,
      fields: [
        {
          name: '🗓️ When',
          value: startAt ? `<t:${String(unix(startAt))}:${form.startFormat}>${until}` : '',
        },
        { name: '📍 Where', value: form.location },
        ...splitDetailParts(form.details).map((value) => ({ name: NO_HEADING, value })),
      ],
      thumbnail: form.thumbnail,
      image: form.image,
      footer: startAt ? 'Times shown in your local time zone.' : '',
    }),
    components: buttons.length ? [{ type: 1, components: buttons }] : [],
  }
}

export function bookItemPost(
  item: {
    title: string
    summary: string
    coverImage: string
    format: string
    chapters: string
    genres: string
    tropes: string
    comments: string
    sources: { title: string; url: string }[]
  },
  commentsLabel: string,
): DiscordPost {
  return {
    content: '',
    embed: build({
      title: item.title,
      description: item.summary,
      fields: [
        { name: 'Format', value: item.format, inline: true },
        { name: 'Chapters', value: item.chapters, inline: true },
        { name: 'Genres', value: item.genres },
        { name: 'Tropes', value: item.tropes },
        { name: commentsLabel, value: item.comments },
        {
          name: 'Sources',
          value: item.sources
            .filter((source) => source.url.trim())
            .map((source) => `[${source.title.trim() || source.url}](${source.url})`)
            .join('\n'),
        },
      ],
      image: item.coverImage,
    }),
    components: [],
  }
}
