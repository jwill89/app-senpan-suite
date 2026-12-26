import { readFileSync } from 'node:fs'
import {
  test as base,
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test'
import { axeViolations, WCAG_22_AA } from '@jwill89/test-a11y'
import { watchSecurity, type SecurityOptions } from '../../shared/test/e2e/security.js'
import { ADMIN_FILE, SITE_URL, STAFF } from './env.ts'

/** The name the run's bingo card is issued to. */
export const PLAYER = 'Mochi Teacup'

/** An open raffle, as the public list and its own page show it. */
export interface Raffle {
  id: number
  title: string
  description: string
}

/** An open gil lottery, as the public list and its own page show it. */
export interface GilLottery {
  id: number
  title: string
  /** Adds a paid entry of `tickets` tickets, as the admin page or the plugin does. */
  addPaidEntry: (characterName: string, tickets: number) => Promise<void>
}

/** An open gpose booth, as its own page shows it. */
export interface GposeBooth {
  id: number
  title: string
  description: string
}

/**
 * The pattern the run's games are played for: the middle row. Its center is the free
 * space, so the game calls from B, I, G and O only.
 */
const MIDDLE_ROW = [0, 1, 2, 3, 4].map((row) => [0, 1, 2, 3, 4].map(() => row === 2))

/**
 * The run's temporary admin (env.ts): an admin who is not an owner, made on the run's throwaway
 * database with a password made for the run.
 */
export interface AdminAccount {
  username: string
  password: string
}

/** A card issued to {@link PLAYER} in a game that has just started. */
export interface Bingo {
  cardId: string
  board: number[][]
  /** Draws the next number, as the Draw button on the admin Game page does, and returns it. */
  draw: () => Promise<number>
}

/**
 * A page title's accessible name. The titles end in a full stop the stylesheet draws
 * (`.topbar h2::after`), and the name includes it.
 */
export function title(text: string): RegExp {
  return new RegExp(`^${text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}\\.?$`)
}

/**
 * Scrolls a form to its end, where its save bar rests under the fields. Anywhere else the bar
 * floats over whatever the page stopped at, and axe reads a control half under it as too small
 * to press, though a scroll clears it.
 */
async function restSaveBar(page: Page): Promise<void> {
  await page.evaluate(() => {
    let box = document.querySelector('.kit-save-bar')?.parentElement
    while (box) {
      box.scrollTop = box.scrollHeight
      box = box.parentElement
    }
  })
}

/**
 * WCAG 2.2 A, AA and AAA, with axe's best practices: what an admin screen is held to. The
 * pointer is moved off the page's controls first, and their color transitions let finish, so axe
 * reads each color at rest, not halfway into a hover; a hover gets a check of its own.
 */
export async function axeAAA(page: Page): Promise<string[]> {
  await page.mouse.move(0, 0)
  await restSaveBar(page)
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => !(a instanceof CSSTransition) || a.playState !== 'running'),
  )
  return axeViolations(page, { tags: [...WCAG_22_AA, 'wcag2aaa'] })
}

/** The response, once it has succeeded; a failure says which call and why. */
async function ok(response: Promise<APIResponse>): Promise<APIResponse> {
  const answer = await response
  expect(answer.ok(), `${answer.url()}: ${await answer.text()}`).toBe(true)
  return answer
}

async function body<T>(response: Promise<APIResponse>): Promise<T> {
  return (await (await ok(response)).json()) as T
}

/** The toast that says `text`. A screen reader is given its words a second time, elsewhere. */
export function toast(page: Page, text: string): Locator {
  return page.getByRole('region', { name: /^Notifications/ }).getByText(text)
}

/** Picks `option` from one of the kit's selects: a button that opens a list. */
export async function pick(select: Locator, option: string): Promise<void> {
  await select.click()
  await select.page().getByRole('option', { name: option, exact: true }).click()
}

/**
 * Playwright's test, with what the pages need from the run's server, which serves
 * `/images/` from its data folder as production's does:
 *
 * - `staff`: the API, signed in as the run's staff account (an owner and an admin), which
 *   seeds the rest through the endpoints the admin pages call.
 * - `bingo`: a game that has just started, with a card in it.
 * - `raffle`: an open raffle, removed again after the test.
 * - `gilLottery`: an open ticket lottery, seeded with 100,000 gil and selling tickets at
 *   10,000, removed again after the test.
 * - `gposeBooth`: an open basic booth taking five sign-ups for a Solo gpose at 5,000 gil,
 *   removed again after the test.
 * - `admin`: the test's page, signed in as the run's temporary admin ({@link AdminAccount}).
 *
 * Every test holds each answer its page gets from the site to the shared security check: its
 * headers, what it names of the server, and its cookies. `securitySkip` passes rules over, each
 * with its reason, for the tests that set it with `test.use`, and no others.
 */
export const test = base.extend<
  {
    bingo: Bingo
    raffle: Raffle
    gilLottery: GilLottery
    gposeBooth: GposeBooth
    admin: Page
    securitySkip: SecurityOptions['skip']
    security: undefined
  },
  { staff: APIRequestContext }
>({
  securitySkip: [{}, { option: true }],
  security: [
    async ({ page, baseURL, securitySkip }, use) => {
      const watch = watchSecurity(page, { origin: baseURL, skip: securitySkip })
      await use(undefined)
      expect(await watch.problems()).toEqual([])
    },
    { auto: true },
  ],

  staff: [
    async ({ playwright }, use) => {
      const staff = await playwright.request.newContext({ baseURL: SITE_URL })
      await ok(staff.post('/api/v1/auth/login', { data: STAFF }))
      await use(staff)
      await staff.dispose()
    },
    { scope: 'worker' },
  ],

  admin: async ({ page }, use) => {
    // prepare.ts wrote it beside the run's database, once the server's command had made it.
    const account = JSON.parse(readFileSync(ADMIN_FILE, 'utf8')) as AdminAccount
    await ok(page.request.post('/api/v1/auth/login', { data: account }))
    await use(page)
  },

  bingo: async ({ staff }, use) => {
    const { patterns } = await body<{ patterns: { id: number; name: string }[] }>(
      staff.get('/api/v1/patterns'),
    )
    // The API refuses a second pattern with the same grid, so later tests reuse it.
    // Category 1 is the one the migrations seed.
    const pattern =
      patterns.find((p) => p.name === 'Middle Row') ??
      (await body<{ id: number }>(
        staff.post('/api/v1/patterns', {
          data: { name: 'Middle Row', patternData: MIDDLE_ROW, categoryId: 1 },
        }),
      ))
    const card = await body<{ id: string; boardData: number[][] }>(
      staff.post('/api/v1/cards', { data: { playerName: PLAYER } }),
    )
    // A game left running by an earlier test is replaced (its winners unlogged).
    await ok(
      staff.post('/api/v1/game/start', { data: { patternIds: [pattern.id], replace: true } }),
    )
    await use({
      cardId: card.id,
      board: card.boardData,
      // No player delay: the board hears the number as soon as it is drawn.
      draw: async () =>
        (
          await body<{ drawn: { number: number } }>(
            staff.post('/api/v1/game/draw', { data: { delay: 0 } }),
          )
        ).drawn.number,
    })
  },

  raffle: async ({ staff }, use) => {
    const raffle = await body<Raffle>(
      staff.post('/api/v1/raffles', {
        data: {
          title: 'Tea Set Raffle',
          description: 'A porcelain tea set for one lucky guest.',
          rules: '',
          signupInstructions: '',
          entryMode: 'single',
          costPerEntry: 50000,
          tierCosts: [],
          maxEntries: 3,
          prizeImage: '',
          payImage: '',
        },
      }),
    )
    await use(raffle)
    await ok(staff.delete(`/api/v1/raffles/${String(raffle.id)}`))
  },

  gilLottery: async ({ staff }, use) => {
    const lottery = await body<{ id: number; title: string }>(
      staff.post('/api/v1/gil-lotteries', {
        data: {
          title: 'Lantern Lottery',
          description: 'Add to the pot for your chance to win it.',
          signupInstructions: 'Trade the gil to the host.',
          payImage: '',
          image: '',
          entryMode: 'ticket',
          seedGil: 100000,
          ticketPrice: 10000,
          maxTickets: 5,
          minGil: 0,
          maxGil: 0,
          winnerPercent: 60,
          housePercent: 40,
        },
      }),
    )
    const path = `/api/v1/gil-lotteries/${String(lottery.id)}`
    await use({
      ...lottery,
      addPaidEntry: async (characterName, tickets) => {
        await ok(
          staff.post(`${path}/entries`, {
            data: { characterName, world: 'Balmung', tickets, paid: true },
          }),
        )
      },
    })
    await ok(staff.delete(path))
  },

  gposeBooth: async ({ staff }, use) => {
    // The site's types are unique by name, so a later test reuses this one.
    const { types } = await body<{ types: { id: number; name: string }[] }>(
      staff.get('/api/v1/gpose-types'),
    )
    const solo =
      types.find((t) => t.name === 'Solo') ??
      (await body<{ id: number }>(staff.post('/api/v1/gpose-types', { data: { name: 'Solo' } })))
    const booth = await body<GposeBooth>(
      staff.post('/api/v1/gpose-booths', {
        data: {
          title: 'Lantern Gpose',
          description: 'A portrait under the festival lanterns.',
          mode: 'basic',
          maxSignups: 5,
          maxWaitlist: 2,
          perPerson: 1,
          slotStep: 15,
          types: [{ typeId: solo.id, price: 5000 }],
          windows: [],
          examples: [],
        },
      }),
    )
    await use(booth)
    await ok(staff.delete(`/api/v1/gpose-booths/${String(booth.id)}`))
  },
})

export { expect }
