import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { attackApi } from '../../shared/test/e2e/api.js'
import { ROOT, SITE_URL, STAFF } from './env.ts'

// By name, not number: passkeys are for a domain, which an address isn't.
const site = SITE_URL.replace('127.0.0.1', 'localhost')

// Made-up requests to every operation of the API, as a visitor and as an owner on the staff.
test('the API stands up to made-up requests', async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: site })
  const signIn = await request.post('/api/v1/auth/login', { data: STAFF })
  expect(signIn.ok(), await signIn.text()).toBe(true)
  const { cookies } = await request.storageState()
  await request.dispose()
  const problems = await attackApi({
    spec: join(ROOT, 'frontend', 'src', 'api', 'openapi.json'),
    url: `${site}/api/v1`,
    users: {
      visitor: {},
      owner: { Cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; ') },
    },
    emptyIsLeftOut: true,
    // Posting where no webhook is set answers 500, with what to set; none is here.
    allow: [
      'POST /affiliates/{id}/post',
      'POST /announcements/{id}/send',
      'POST /book-clubs/{club}/reading-lists/{id}/publish',
      'POST /ema-boards/{id}/plaques/{plaqueId}/approve',
      'POST /ema-requests/{id}/post',
      'POST /tea-rooms/{id}/post',
      'Stateful tests',
    ].map((operation) => ({
      rule: 'not_a_server_error' as const,
      operation,
      reason: 'No Discord webhook is set, which it says with a 500.',
    })),
    endsSession: ['POST /auth/logout', 'POST /auth/login', 'POST /auth/register'],
  })
  expect(problems).toEqual([])
})
