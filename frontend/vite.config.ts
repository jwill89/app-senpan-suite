import { fileURLToPath, URL } from 'node:url'
import { rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { visualizer } from 'rollup-plugin-visualizer'
import { changelogPlugin } from './config/changelog-plugin.ts'
import { vueColorStyleNonce } from './config/style-nonce-plugin.ts'
import { vitestDefaults } from '../shared/test/web/vitest.js'

// The build goes where the Go server embeds it (backend/internal/web, embed.FS):
// Go embeds only files inside its own module, and the binary serves the SPA. So the
// front end builds before any Go build, test or lint.
const outDir = '../backend/internal/web/dist'

// The Markdown editor's libraries, which only the admin's pages may load.
const EDITOR_CHUNK = 'editor'

// Static images (logo/favicon/share_banner) live in `public/images/`, and the game's
// sound effects in `public/sounds/` (git-ignored), so they are available during
// `vite dev`. In production, the server serves both from the PERSISTENT `images/` and
// `sounds/` folders in its data folder, so the copies Vite would otherwise bake into
// the build are redundant, and the sounds must never ship in the binary. This plugin
// removes them after the build so the binary embeds only the SPA shell + hashed
// `assets/`.
function stripDistImages(): Plugin {
  return {
    name: 'strip-dist-images',
    apply: 'build',
    async closeBundle() {
      for (const folder of ['images', 'sounds']) {
        await rm(fileURLToPath(new URL(`./${outDir}/${folder}`, import.meta.url)), {
          recursive: true,
          force: true,
        })
      }
    },
  }
}

// Social platforms (Discord, Twitter/X, Facebook...) aggressively cache an OG/
// Twitter card image by URL, so a replaced share banner keeps showing the stale
// one. This plugin appends a `?v=<hash>` cache-buster to the og:image/
// twitter:image URLs in index.html (replacing the `__OG_VERSION__` placeholder),
// derived from the SHA-256 of the actual share_banner.png. The query string
// doesn't affect file serving (the server ignores it), but a new hash is a new URL
// to scrapers - so the card refreshes exactly when the image changes, and stays
// stable (no needless re-scrapes) when it doesn't. Falls back to a build
// timestamp if the file can't be read.
function ogImageCacheBust(): Plugin {
  let version = 'dev'
  try {
    const buf = readFileSync(
      fileURLToPath(new URL('./public/images/share_banner.png', import.meta.url)),
    )
    version = createHash('sha256').update(buf).digest('hex').slice(0, 12)
  } catch {
    version = Date.now().toString(36)
  }
  return {
    name: 'og-image-cache-bust',
    transformIndexHtml(html) {
      return html.replaceAll('__OG_VERSION__', version)
    },
  }
}

/** Matches the modules of the packages whose path starts with one of these. */
function packages(...names: string[]): RegExp {
  return new RegExp(`[\\\\/]node_modules[\\\\/](?:${names.join('|')})`)
}

// Rarely-changing libraries each get their own chunk, so they cache independently of app code
// and a page downloads only what it uses. A chunk takes in what its modules depend on too, so
// the order matters: whatever the first page starts with is claimed before the lazy chunks. In
// one flat list the editor's chunk took the positioning library it shares with the kit's menus,
// and every visitor's first page then downloaded the whole editor with it.
const vendorChunks = [
  { name: 'vue', test: packages('@?vue/', 'pinia/', 'vue-router/'), priority: 3 },
  { name: 'fontawesome', test: packages('@fortawesome/'), priority: 3 },
  // Not the stylesheets: the kit's has to follow the line in layers.css that puts Senpan's
  // element rules under it, and a file of its own would load first.
  {
    name: 'startup',
    tags: ['$initial' as const],
    test: /[\\/]node_modules[\\/](?!.*\.css)/,
    priority: 2,
  },
  { name: 'markdown', test: packages('markdown-it/'), priority: 1 },
  { name: 'draggable', test: packages('vue-draggable-plus/', 'sortablejs/'), priority: 1 },
  // The Markdown editor: Tiptap, the ProseMirror engine under it (and that engine's own small
  // dependencies), the Markdown parser it reads with, and the link finder.
  {
    name: EDITOR_CHUNK,
    test: packages(
      '@tiptap/',
      'prosemirror-',
      'orderedmap/',
      'rope-sequence/',
      'w3c-keyname/',
      'marked/',
      'linkifyjs/',
    ),
    priority: 1,
  },
  { name: 'emojipicker', test: packages('vue3-emoji-picker/'), priority: 1 },
]

// Output files a public visitor can never reach. Filled during the build and read
// by the service worker's `manifestTransforms` below.
//
// Precaching is a SEPARATE question from code-splitting. The admin bundles are
// lazy-loaded, so they never touch a player's initial page load - but `globPatterns`
// sweeps every emitted file into the precache, so without this exclusion the service
// worker would download them on first visit: every admin view and the Markdown
// editor's engine, for visitors who cannot open the admin at all.
//
// This is computed from the real module graph rather than from file-name
// patterns, because the names do not carry the answer: `emojipicker` and
// `fontawesome` look like admin tooling, and both are reachable from public views.
const adminOnlyOutput = new Set<string>()

function markAdminOnlyOutput(): Plugin {
  interface Chunk {
    isEntry: boolean
    facadeModuleId: string | null
    imports: string[]
    dynamicImports: string[]
    viteMetadata?: { importedCss?: Set<string>; importedAssets?: Set<string> }
  }
  return {
    name: 'mark-admin-only-output',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = new Map<string, Chunk>()
      for (const [file, output] of Object.entries(bundle)) {
        if (output.type === 'chunk') {
          chunks.set(file, output)
        }
      }

      const facadeOf = (file: string) =>
        (chunks.get(file)?.facadeModuleId || '').split('\\').join('/')
      const isAdmin = (file: string) =>
        facadeOf(file).includes('/components/admin/') || facadeOf(file).includes('/AdminView.')

      // The entry dynamically imports the router, which in turn dynamically
      // imports AdminView - so an unrestricted walk reaches every chunk and
      // proves nothing. Admin chunks are barriers: what a public visitor can
      // reach is what the walk finds WITHOUT passing through one.
      const reachable = new Set<string>()
      const queue = [...chunks.keys()].filter(
        (f) => chunks.get(f)?.isEntry || (facadeOf(f).includes('/views/') && !isAdmin(f)),
      )
      while (queue.length) {
        const file = queue.pop()
        if (!file || reachable.has(file) || !chunks.has(file) || isAdmin(file)) {
          continue
        }
        reachable.add(file)
        const chunk = chunks.get(file)
        if (chunk) {
          queue.push(...chunk.imports, ...chunk.dynamicImports)
        }
      }

      // A chunk's stylesheet and the fonts that stylesheet pulls ride with it. A
      // sidecar shared with anything public stays precached.
      const sidecarsOf = (file: string) => [
        ...(chunks.get(file)?.viteMetadata?.importedCss ?? []),
        ...(chunks.get(file)?.viteMetadata?.importedAssets ?? []),
      ]
      const publicSidecars = new Set([...reachable].flatMap(sidecarsOf))
      adminOnlyOutput.clear()
      for (const file of chunks.keys()) {
        if (reachable.has(file)) {
          continue
        }
        adminOnlyOutput.add(file)
        for (const sidecar of sidecarsOf(file)) {
          if (!publicSidecars.has(sidecar)) {
            adminOnlyOutput.add(sidecar)
          }
        }
      }
    },
  }
}

// Proves the exclusion above actually reached the generated service worker.
//
// It rests on two things that are not ours: that `generateBundle` runs before
// vite-plugin-pwa's `closeBundle`, and that workbox still honors
// `manifestTransforms`. If either stops holding, the precache silently returns to
// carrying every admin bundle - no error, no visible symptom, just the admin
// views and the editor back on every first visit. Registered AFTER VitePWA so sw.js exists by the time this
// runs; `closeBundle` hooks fire in plugin order.
function verifyAdminNotPrecached(): Plugin {
  let outDir = 'dist'
  return {
    name: 'verify-admin-not-precached',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const sw = fileURLToPath(new URL(`./${outDir}/sw.js`, import.meta.url))
      let source: string
      try {
        source = readFileSync(sw, 'utf-8')
      } catch {
        // Not "no PWA in this build" - this plugin is ordered after the one that
        // writes sw.js, so by here it must exist. A stale copy left by an earlier
        // build would let this check pass while the exclusion was broken, so a
        // missing file is a failure, not a skip.
        this.error(`expected a generated service worker at ${sw}, found none`)
        return
      }
      const precached = new Set([...source.matchAll(/url:"([^"]+)"/g)].map((match) => match[1]))
      const leaked = [...adminOnlyOutput].filter((file) => precached.has(file))
      if (leaked.length) {
        this.error(
          `${leaked.length} admin-only file(s) reached the service-worker precache, ` +
            `so every visitor would download them: ${leaked.slice(0, 3).join(', ')}` +
            (leaked.length > 3 ? ', ...' : ''),
        )
      }
      // What a public page can reach is precached, so an editor swept in by a chunk they share
      // would pass the check above while every visitor downloaded it.
      if ([...precached].some((file) => file?.startsWith(`assets/${EDITOR_CHUNK}-`))) {
        this.error(
          "the Markdown editor's chunk can be reached from a public page, so every visitor " +
            'would download it: see `vendorChunks`',
        )
      }
      if (!adminOnlyOutput.size) {
        this.error(
          'no admin-only output was identified - the reachability walk in ' +
            'markAdminOnlyOutput is no longer finding the admin chunks',
        )
      }
    },
  }
}

// The app's semantic version, read from package.json and baked into the bundle as
// the global `__APP_VERSION__` (see env.d.ts). The admin footer compares it with the
// version the server reports, so an open tab can tell it is behind a deploy.
const frontendVersion = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf-8'),
).version as string

// https://vite.dev/config/
//
// During development the Vite dev server serves the SPA and proxies `/api/*`
// (REST + the live event streams) to the Go server (default :8080), so the SPA talks to it
// without CORS friction. In production the Go binary serves everything: the build
// is embedded in it (outDir above), the uploads come from its data folder, and
// Apache proxies every path to it.
//
// The logo, the favicon and the share banner are under `/images/` in `public/` for
// development; production's are the data folder's. The uploads are under it too, in the
// Go server's data folder, so an `/images/` path `public/` has no file for goes to it.
export default defineConfig({
  plugins: [
    vue(),
    changelogPlugin(),
    vueColorStyleNonce(),
    // Must precede VitePWA: it fills `adminOnlyOutput` in `generateBundle`, which
    // the PWA plugin's manifest transform reads later, at `closeBundle`.
    markAdminOnlyOutput(),
    // Installable PWA + offline app-shell. The service worker auto-updates on
    // each deploy (new precache manifest). The API (its event streams included), the
    // persistent /images/ and the embeds are explicitly excluded from the SPA navigation
    // fallback so they always hit the network (and the server's own handling of them).
    VitePWA({
      registerType: 'autoUpdate',
      // Static images live in the server's persistent images/ folder (stripped from
      // dist), so they are not bundled/precached - referenced by absolute URL.
      includeAssets: [],
      manifest: {
        name: 'Senpan App Suite',
        short_name: 'Senpan',
        description: 'Bingo Night + raffles for the Senpan Tea House.',
        theme_color: '#1a1c17',
        background_color: '#1a1c17',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          // Generated as full-bleed resizes of the 512x512 favicon (see
          // deploy/images + public/images). The favicon already has its own
          // square, centered background (sage), so it doubles as the maskable
          // icon - the solid bg fills the mask's margins while the logo stays
          // centered (no extra padding/letter-boxing, no white-on-white).
          { src: '/images/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/images/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/images/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precache the built SPA shell + hashed assets.
        globPatterns: ['**/*.{js,css,html,svg,woff,woff2}'],
        // ...minus the admin-only half of them (see markAdminOnlyOutput). A
        // player or public visitor never downloads the admin bundles; an admin
        // fetches them on demand and the runtime rule below keeps them, so they
        // still work offline after one visit.
        manifestTransforms: [
          (entries) => ({
            manifest: entries.filter((entry) => !adminOnlyOutput.has(entry.url)),
            warnings: [],
          }),
        ],
        runtimeCaching: [
          {
            // Everything under assets/ is content-hashed, so a cached copy can
            // never be stale - a changed file is a changed URL. This is what
            // catches the admin bundles the precache no longer carries.
            urlPattern: /\/assets\/.+\.(?:js|css|woff2?|ttf)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'app-assets',
              expiration: { maxEntries: 150, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
        // SPA deep-link fallback: any other navigation gets the precached index.html,
        // with the headers stored beside it, the ordinary page's
        // `frame-ancestors 'none'` and `X-Frame-Options: DENY` among them. So the
        // worker never takes the API, /images/ or an embed's page: the server answers
        // /embed/ with a framing policy of its own (internal/web), and from here the
        // allowed sites' frames would be refused. Nor a secret link (/f/, /u/), which
        // the server opens and redirects from (internal/server/links.go): answered from
        // here, it would open nothing. internal/web's tests read the built sw.js for
        // these entries.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/images\//, /^\/embed\//, /^\/f\//, /^\/u\//],
        cleanupOutdatedCaches: true,
      },
    }),
    verifyAdminNotPrecached(),
    stripDistImages(),
    ogImageCacheBust(),
    // `npm run analyze` writes stats.html (git-ignored) with a treemap of bundle
    // sizes, beside this file rather than in the build, which the binary embeds.
    ...(process.env.ANALYZE
      ? [
          visualizer({
            filename: 'stats.html',
            gzipSize: true,
            brotliSize: true,
          }) as Plugin,
        ]
      : []),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(frontendVersion),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // The unit specs. Only the Vue compiler, the `changelog` virtual module, the `@` alias and
  // `__APP_VERSION__` above matter to them; the build-only plugins here apply to `build` alone.
  // `npm run test:coverage` fails below the floor: a little under what the specs reach.
  // Raise it as specs land; never lower it.
  test: {
    ...vitestDefaults({
      include: ['src/__tests__/**/*.spec.ts'],
      // Stubs the globally registered <font-awesome-icon> for every mount.
      setupFiles: ['./vitest.setup.ts'],
      floor: { statements: 43, branches: 30.5, functions: 32.5, lines: 43 },
    }),
    // Test helpers (describe/it/expect/vi) are imported explicitly per file so
    // type-checking works without extra global type config.
    globals: false,
    // Component styles aren't needed for behavior tests; skipping keeps runs fast. The kit's
    // token mapping is read by its spec, so it alone isn't skipped.
    css: { include: [/kit-theme\.css/] },
    // restoreMocks puts spies back but keeps a vi.fn()'s recorded calls; the
    // assertions on call counts expect each test to start from none.
    clearMocks: true,
  },
  // Absolute base: required for Vue Router history mode so deep-link refreshes
  // (e.g. /admin/bingo/cards) resolve hashed assets from the document root /assets/
  // rather than relative to the current path. The server serves the SPA at the
  // site's root and falls back to index.html for unknown paths (internal/web).
  base: '/',
  // The server answers every page with a fresh nonce in its Content-Security-Policy and
  // puts the same nonce where this placeholder stands (internal/web). Vite writes it on
  // the tags it adds to index.html and in a <meta property="csp-nonce">, from which the
  // app reads it for the <style> and <script> elements it adds itself (src/lib/csp.ts).
  html: { cspNonce: '__CSP_NONCE__' },
  server: {
    port: 5173,
    proxy: {
      // The API -> Go backend, the live event streams included: the proxy pipes
      // each answer through as it comes, so an event reaches the page the moment
      // the server flushes it, and it sets no timeout that would cut a long stream.
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://localhost:8080',
        changeOrigin: true,
      },
      // The uploaded pictures; the app's own are in public/.
      '/images/': {
        target: process.env.VITE_API_TARGET || 'http://localhost:8080',
        changeOrigin: true,
        bypass: (req) => {
          const path = new URL(req.url ?? '/', 'http://localhost').pathname
          return existsSync(fileURLToPath(new URL(`./public${path}`, import.meta.url)))
            ? req.url
            : undefined
        },
      },
      // The Carrd projects, which the Carrd Upload tab previews from this site.
      '/carrd/': {
        target: process.env.VITE_API_TARGET || 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    // The largest intentional chunk is `startup` (~690 kB minified, 157 KiB over the wire): the
    // component kit, which is one module today, with Reka UI under it. The next is the Markdown
    // editor's, which an admin fetches only when a view with an editor opens. The advisory
    // warning sits just above them, low enough to flag genuinely new bloat.
    chunkSizeWarningLimit: 750,
    rolldownOptions: {
      // The editor and the emoji picker are loaded lazily too, by MarkdownEditor.vue and
      // EmojiPickerModal.vue, so they're fetched only when one opens.
      output: { codeSplitting: { groups: vendorChunks } },
    },
  },
})
