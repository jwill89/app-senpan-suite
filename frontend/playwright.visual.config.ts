import { defineConfig } from '@playwright/test'
import config from './playwright.config.ts'

// The screens as they look before the move onto the component kit
// (plans/kit-rollout.md), for comparison after step 4, which should change nothing
// on screen, and in later steps. Not part of `npm run test:e2e` or CI: run from a
// commit before step 4 with `--update-snapshots` to take the baseline, and without
// it to compare (`task kit:screens`). The baseline lives in devdata/, which git
// ignores, since it is pictures of one machine's browser.
export default defineConfig({
  ...config,
  testMatch: '**/*.visual.ts',
  snapshotPathTemplate: '{testDir}/../../devdata/kit-baseline/screens/{arg}{ext}',
  use: {
    ...config.use,
    viewport: { width: 1280, height: 900 },
    // One zone and language, whatever the machine's, so dates and numbers draw alike.
    timezoneId: 'America/Chicago',
    locale: 'en-US',
  },
  expect: {
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', scale: 'css' },
  },
})
