import { describe, expect, it } from 'vitest'
import { createMarkdownEditor, toMarkdown } from '@/lib/markdownEditor'

/**
 * Not a spec: a capture for the move onto the component kit (plans/kit-rollout.md, step 7),
 * run only when KIT_BASELINE_DB names a database (`task kit:markdown` gives devdata's copy of
 * the live one). It reads every Markdown value staff wrote with the editor and writes
 * kit-baseline/markdown.json beside the database: each value as stored, and as today's editor
 * writes it back once it has loaded it, which is what the first save of any edit to that field
 * stores. Step 7 runs the same values through KitMarkdownEditor and compares, field by field;
 * this can only be taken while today's editor exists. The file stays beside the database, out
 * of the repo, since it is the live site's text.
 */

/** A query on the database, as node:sqlite's statements answer. */
interface Statement {
  all: (...params: string[]) => unknown[]
  get: () => unknown
}

interface Database {
  prepare: (sql: string) => Statement
  close: () => void
}

/**
 * The little of Node the capture uses. The specs are type-checked with the app's own config,
 * which leaves Node's types out (tsconfig.app.json), so it is reached through
 * process.getBuiltinModule and typed here.
 */
interface NodeProcess {
  env: Partial<Record<string, string>>
  getBuiltinModule: ((id: 'node:fs') => {
    mkdirSync: (path: string, options: { recursive: true }) => void
    writeFileSync: (path: string, data: string) => void
  }) &
    ((id: 'node:path') => {
      resolve: (...paths: string[]) => string
      dirname: (path: string) => string
      join: (...paths: string[]) => string
    }) &
    ((id: 'node:sqlite') => {
      DatabaseSync: new (path: string, options: { readOnly: boolean }) => Database
    })
}

const node = (globalThis as unknown as { process: NodeProcess }).process
const database = node.env.KIT_BASELINE_DB

/**
 * The dialect step 7 gives each field: Discord's where the text is posted to Discord, the
 * Markdown Senpan's own pages draw with markdown-it everywhere else.
 */
type Dialect = 'discord' | 'commonmark'

/** A column staff write with the editor: its table, the column, what names a row, and its dialect. */
const COLUMNS: [table: string, column: string, name: string, dialect: Dialect][] = [
  ['announcements', 'details', 'title', 'discord'],
  ['tea_rooms', 'description', 'name', 'discord'],
  ['affiliates', 'details', 'name', 'discord'],
  ['reading_list_items', 'summary', 'title', 'discord'],
  ['reading_list_items', 'comments', 'title', 'discord'],
  ['game_presets', 'game_details', 'name', 'commonmark'],
  ['raffles', 'description', 'title', 'commonmark'],
  ['raffles', 'rules', 'title', 'commonmark'],
  ['raffles', 'signup_instructions', 'title', 'commonmark'],
  ['garapons', 'details', 'title', 'commonmark'],
  ['stamp_rallies', 'details', 'title', 'commonmark'],
  ['stamp_rallies', 'redeem_instructions', 'title', 'commonmark'],
  ['festival_maps', 'description', 'title', 'commonmark'],
  ['festival_stall_occupants', 'description', 'title', 'commonmark'],
  ['ema_boards', 'instructions', 'title', 'commonmark'],
  ['gpose_booths', 'description', 'title', 'commonmark'],
  ['gpose_booths', 'turn_details', 'title', 'commonmark'],
  ['gil_lotteries', 'description', 'title', 'commonmark'],
  ['gil_lotteries', 'signup_instructions', 'title', 'commonmark'],
  ['forms', 'description', 'title', 'commonmark'],
  ['forms', 'confirmation', 'title', 'commonmark'],
]

/** The settings written with the editor: the game's details and the Bingo join prompt. */
const SETTINGS = ['game_details', 'bingo_join_prompt']

interface Stored {
  field: string
  id: number | string
  name: string
  dialect: Dialect
  stored: string
}

interface FormDefinition {
  sections?: {
    title?: string
    description?: string
    questions?: { key?: string; type?: string; label?: string; help?: string }[]
  }[]
}

/** Every stored value, and the fields an older copy of the database doesn't have yet. */
function read(db: Database): { values: Stored[]; missing: string[] } {
  const values: Stored[] = []
  const missing: string[] = []
  for (const [table, column, name, dialect] of COLUMNS) {
    try {
      const rows = db
        .prepare(
          `SELECT id, ${name} AS name, ${column} AS text FROM ${table} WHERE ${column} != '' ORDER BY id`,
        )
        .all() as { id: number; name: string; text: string }[]
      for (const row of rows) {
        values.push({
          field: `${table}.${column}`,
          id: row.id,
          name: row.name,
          dialect,
          stored: row.text,
        })
      }
    } catch {
      missing.push(`${table}.${column}`)
    }
  }
  const settings = db
    .prepare(
      `SELECT key, value FROM settings WHERE key IN (${SETTINGS.map(() => '?').join(', ')}) AND value != '' ORDER BY key`,
    )
    .all(...SETTINGS) as { key: string; value: string }[]
  for (const s of settings) {
    values.push({
      field: `settings.${s.key}`,
      id: s.key,
      name: s.key,
      dialect: 'commonmark',
      stored: s.value,
    })
  }
  // A form's sections and questions are in its current revision's definition: a section's
  // description, a statement's text and every question's help are Markdown.
  try {
    const forms = db
      .prepare(
        'SELECT f.id, f.title, r.definition FROM forms f JOIN form_revisions r ON r.id = f.revision_id ORDER BY f.id',
      )
      .all() as { id: number; title: string; definition: string }[]
    for (const form of forms) {
      const definition = JSON.parse(form.definition) as FormDefinition
      for (const [s, section] of (definition.sections ?? []).entries()) {
        const at = `${form.title} / section ${String(s + 1)}`
        const add = (part: string, text: string | undefined): void => {
          if (text) {
            values.push({
              field: `form_revisions.${part}`,
              id: form.id,
              name: at,
              dialect: 'commonmark',
              stored: text,
            })
          }
        }
        add('section.description', section.description)
        for (const question of section.questions ?? []) {
          if (question.type === 'statement') {
            add('statement.label', question.label)
          }
          add('question.help', question.help)
        }
      }
    }
  } catch {
    missing.push('form_revisions.definition')
  }
  return { values, missing }
}

/** What today's editor writes back for `markdown` once it has loaded it, as MarkdownEditor.vue loads it. */
function writtenBack(markdown: string): string {
  const editor = createMarkdownEditor({
    element: document.createElement('div'),
    content: markdown,
    placeholder: '',
    onUpdate: () => undefined,
    onTransaction: () => undefined,
    onBlur: () => undefined,
  })
  try {
    return toMarkdown(editor)
  } finally {
    editor.destroy()
  }
}

describe.skipIf(!database)('the stored Markdown, as today’s editor writes it back', () => {
  it('is captured beside the database', { timeout: 120_000 }, () => {
    const { mkdirSync, writeFileSync } = node.getBuiltinModule('node:fs')
    const { dirname, join, resolve } = node.getBuiltinModule('node:path')
    const { DatabaseSync } = node.getBuiltinModule('node:sqlite')
    const path = resolve(database ?? '')
    const db = new DatabaseSync(path, { readOnly: true })
    const { user_version: schema } = db.prepare('PRAGMA user_version').get() as {
      user_version: number
    }
    const { values, missing } = read(db)
    db.close()
    expect(values.length).toBeGreaterThan(0)

    const entries = values.map((v) => {
      const today = writtenBack(v.stored)
      return { ...v, today, changed: today !== v.stored }
    })
    // How many of each field's values the editor writes back differently, to read first.
    const fields: Record<string, { values: number; changed: number }> = {}
    for (const e of entries) {
      const tally = (fields[e.field] ??= { values: 0, changed: 0 })
      tally.values += 1
      tally.changed += e.changed ? 1 : 0
    }
    const out = join(dirname(path), 'kit-baseline', 'markdown.json')
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(
      out,
      `${JSON.stringify(
        {
          database: path,
          schema,
          app: __APP_VERSION__,
          capturedAt: new Date().toISOString(),
          missing,
          fields,
          entries,
        },
        null,
        2,
      )}\n`,
    )
  })
})
