import { defineConfig } from '@playwright/test'
import e2e from './playwright.config.ts'
import { serverEnv } from './e2e/env.ts'

const [server] = [e2e.webServer].flat()
if (!server) {
  throw new Error('playwright.config.ts starts no server to attack.')
}

// The attack on the API (e2e/api.attack.ts): the end-to-end tests' own server, new and empty,
// and no browser. On its own, since what it leaves behind is made up. The server is told to go
// through a proxy it can't reach, so it finds every outside service down; the build in front
// of it may still fetch Go's modules.
export default defineConfig({
  ...e2e,
  testMatch: '*.attack.ts',
  timeout: 300_000,
  retries: 0,
  webServer: {
    ...server,
    env: {
      ...serverEnv,
      HTTP_PROXY: 'http://127.0.0.1:9',
      HTTPS_PROXY: 'http://127.0.0.1:9',
      NO_PROXY: 'proxy.golang.org,sum.golang.org,storage.googleapis.com',
    },
  },
})
