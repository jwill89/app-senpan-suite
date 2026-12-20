import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * Where the end-to-end run serves the suite: the app as production runs it, the Go
 * binary serving the API and the SPA it embeds. It is built from this checkout (after
 * the front end's build, which it embeds) into the OS temp folder and runs there on a
 * throwaway database and data folder, on its own port, with every Discord post held back.
 */
export const PORT = 8184
export const SITE_URL = `http://127.0.0.1:${String(PORT)}`

export const ROOT = resolve(import.meta.dirname, '../..')
export const DATA_DIR = join(tmpdir(), 'senpan-e2e')
export const DATABASE = join(DATA_DIR, 'database.sqlite')
/** The server's own data folder (`-data`): the uploads and the plugin repository it serves. */
export const SERVER_DATA = join(DATA_DIR, 'data')
export const LOG_FILE = join(DATA_DIR, 'senpan.log')
export const SERVER = join(DATA_DIR, process.platform === 'win32' ? 'app-suite.exe' : 'app-suite')

/**
 * The run's staff account, which signs in to seed the rest: an owner and an admin, made on
 * the throwaway database with the host's own command (`app-suite admin -password-stdin`),
 * as a host's first admin is made.
 */
export const STAFF = { username: 'e2e-owner', password: 'e2e owner password' }

/**
 * The run's temporary admin, as an admin who is not an owner signs in: made by prepare.ts with
 * the host's command, on the run's throwaway database, with a password made for the run and
 * kept only in this file beside that database (never in the checkout), so both go together.
 */
export const ADMIN_USERNAME = 'e2e-admin'
export const ADMIN_FILE = join(DATA_DIR, 'admin.json')

/**
 * The flags `task dev:backend` runs the API with, every path the run's own. The server's
 * defaults point at the production layout, and devdata/ is the developer's own data, so
 * each one is given. `-webhook-dry-run` logs every Discord post instead of sending it.
 */
export const serverFlags: Record<string, string> = {
  '-addr': `127.0.0.1:${String(PORT)}`,
  '-db': DATABASE,
  '-data': SERVER_DATA,
  '-log-file': LOG_FILE,
  // A form's link is kept sealed, so the run's server makes its own key here.
  '-seal-key-file': join(DATA_DIR, 'seal.key'),
}

/**
 * The environment the API starts with, over the one it is started from: each setting
 * main.go falls back to an environment variable for is set here, so nothing in the
 * shell can turn on Turnstile, open CORS or redirect a webhook to a real channel.
 */
export const serverEnv: Record<string, string> = {
  APPSUITE_TURNSTILE_SECRET: '',
  APPSUITE_TURNSTILE_SITEKEY: '',
  APPSUITE_CORS_ORIGINS: '',
  APPSUITE_WEBHOOK_OVERRIDE: '',
  APPSUITE_WEBHOOK_DRY_RUN: '1',
  // The key file above, not one from the shell.
  APPSUITE_SEAL_KEY: '',
  // No OneDrive: the MCDF library's pages are held as a server without the app has them.
  APPSUITE_ONEDRIVE_CLIENT_ID: '',
  APPSUITE_ONEDRIVE_CLIENT_SECRET: '',
  APPSUITE_OWNERS: STAFF.username,
  // The policy is enforced, so the run's pages are held to it.
  APPSUITE_CSP_REPORT_ONLY: '',
}
