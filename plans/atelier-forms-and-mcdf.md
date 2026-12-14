# Plan: Forms and the MCDF library (Atelier Yao)

Written 2026-12-07 against app 5.17.0 / plugin 4.3.0.0 / schema v92. Two new pages in the Atelier Yao section of the admin sidebar, beside Carrd Upload and Font Upload:

1. **Forms**: staff build a form (sections, question types, questions that show only when an earlier answer says so), share it by a link only, and read the responses in a table they can export as CSV or Excel.
2. **MCDF Library**: staff make a folder (a character or a project) and one or more upload links for it. A link opens a page where anyone holding it sends an MCDF, a screenshot and a comment, straight into that folder in the owner's OneDrive, as Kindred Nights keeps its staff MCDFs. Staff browse, download and delete; uploaders only upload.

**Status:** done. Forms was released as 5.18.0 (phases 1 to 4) and the MCDF Library as 5.19.0 (phases 5 to 7), deployed on 2026-12-08, when a real MCDF went through an upload link into the owner's OneDrive. The owner settled every decision below on 2026-12-07; PLAN.md and docs/decisions.md took the Forms decisions (1 to 5 and 11) with 5.18.0, and the MCDF Library's (6 to 10) with 5.19.0.

## Decisions (settled by the owner, 2026-12-07)

| # | Question | Decision | Considered instead |
|---|---|---|---|
| 1 | Build the form builder or adopt a package? | **Build it**, on what the app already has (vue-draggable-plus, Tiptap, the `ui/` primitives, DataTable). See [Packages considered](#packages-considered). | SurveyJS: its renderer is MIT, but its drag-and-drop builder (Creator) needs a paid developer license, and the server would have to re-implement its expression language in Go to validate answers. |
| 2 | How do sections show to the person filling the form in? | **Every section on one page**, as headed groups, a section or question appearing or going as the answers above it change. | One section per step, with Back and Next. |
| 3 | Excel export | **A small XLSX writer of our own** in Go (one sheet, header row, about 200 lines over `archive/zip`). | `github.com/xuri/excelize/v2` (BSD-3), which brings six more modules for features we would not use. |
| 4 | Can staff copy a link again later? | **Yes.** Each link is kept sealed under a host-only key (`APPSUITE_SEAL_KEY`) beside its SHA-256 hash, which the lookup uses. The MCDF library needs that key anyway, for the OneDrive sign-in. | Shown once, stored only as a hash (as Discord sign-up links are); a lost link is replaced. |
| 5 | What happens when a link is opened? | **The standard's way**: the server checks the token, records access in the visitor's session and redirects to the page, so the token leaves the address bar, the history and any Referer. | Keep the token in the page's address, as garapon and stamp-card links do. |
| 6 | Screenshot previews on the admin page | **A small thumbnail kept on the droplet** (JPEG, 480 px wide, staff-only), made at upload; the full screenshot is read from OneDrive through the server when opened. | No copy on the droplet, every preview fetched from OneDrive through the server. |
| 7 | "A link to the folder itself" | **A view-only share link, as Kindred's**: "Anyone with the link, Can view", here one per folder, made by the app when the folder is made. See [Folder links](#folder-links). | The folder's OneDrive address (`webUrl`), which opens only for the owner. |
| 8 | Does the upload page ask who is uploading? | **No.** A link's label says who it is for, and staff make one link per person when a folder has several contributors. Each upload records the link it came through. | Ask a character name and world (the WorldPicker), as the other public sign-ups do. |
| 9 | The 20 GB limit | **20 GiB for the whole library**, counting each MCDF and its screenshot, and reserving an upload's full size from the moment it starts. Each MCDF up to 2 GiB (Kindred's cap). | A limit per folder as well. |
| 10 | Who connects OneDrive? | **An owner** (`APPSUITE_OWNERS`), signed in with a session, as Kindred limits it to its owners. Anyone with the MCDF page sees how the connection stands. | Any admin. |
| 11 | Editing a form that has responses | **Allowed.** Each saved change is a new revision and every response keeps the revision it was answered under. Changing the type of a question that has answers is refused (make a new question instead); a removed question's answers stay and show as "removed" columns. | Lock a form's questions once it has a response. |

Not in this plan unless the owner asks: Discord notices for new responses or uploads, file-upload questions, quizzes or scores, respondents editing their answers, one response per person (there is no identity to hold it to), a public list of forms, and plugin pages for either feature.

## Groundwork both features share

### Link-only pages

Both features hand out secret links: `https://apps.senpan.cafe/f/<token>` opens a form, `https://apps.senpan.cafe/u/<token>` an upload page. The token is random (`crypto/rand`, as the app's other links), and the server keeps its SHA-256 hash for the lookup and, under decision 4, a sealed copy for staff to copy again.

- **Opening a link** is two plain routes in `server/site.go`, outside huma since they answer a browser with a redirect: hash the token, find the form or upload link, add a grant to the visitor's session (`link_grants`: the form id with its link's generation, or the upload link's id), and answer 303 to `/forms/<id>` or `/mcdf-upload/<id>`. Any other outcome answers 303 to `/link?error=invalid` (no link has the token: mistyped, replaced or revoked) or `?error=failed` (the lookup failed), a page that says why (`LinkView`), as Discord sign-in sends its failures to the sign-in page. A miss counts against `linkOpenLimiter` (30 per address in 10 minutes); past it, every link answers `?error=busy` without a lookup, so tokens can't be walked. A link that works never counts, nor resets the count.
- **Every read and write the page makes checks the grant**, and the grant names the link as well as the form or folder: a form given a new link, or an upload link revoked, ends access for everyone who opened the old one, at once. A page opened without a grant is a 404, the same as an unknown id.
- **The service worker** answers navigations from its precache, so without a change a returning visitor's `/f/...` never reaches the server (the trap the festival map's embed hit). `/^\/f\//` and `/^\/u\//` join `navigateFallbackDenylist` in `vite.config.ts`, with an end-to-end test that opens a link with the worker installed, beside the embed's in `csp.spec.ts`.
- **Logs:** `logredact.go` redacts both prefixes to a short hash, and the vhost leaves them out of Apache's access log (`SetEnvIf Request_URI "^/(f|u)/" secretlink` and `env=!secretlink` on each `CustomLog`), as the security standard asks.
- **Sessions:** a visitor nobody has signed in already gets an SCS session when something needs one (passkey and Discord sign-in keep their state there before anyone is signed in); grants add a small list to it, capped at the 50 newest.

### The sealing key

`APPSUITE_SEAL_KEY`, 32 bytes in base64, in the host's env file. It seals the form and upload links (decision 4), each folder's OneDrive share link (decision 7), the OneDrive refresh token and each OneDrive upload session's address, each sealed value bound to what it is (AES-256-GCM with a purpose label, Kindred's `seal.go`). The deploy makes one on the host (32 bytes from `/dev/urandom`) when the env file has none, as Kindred's deploy makes `KN_ONEDRIVE_KEY`, so it never leaves the host and needs no new binary to make. The database, its backups and the dev copy the deploy pulls hold nothing a link or the OneDrive sign-in can be read from. `task dev:backend` passes `-seal-key-file ../devdata/seal.key`, which the server makes on the first run; a link pulled down from production can't be opened in development, and the admin page says to make a new one there.

### Pages, permissions and the sidebar

| Page | Permission key | Route |
|---|---|---|
| Forms | `atelier-forms` | `/admin/atelier/forms` |
| MCDF Library | `atelier-mcdf` | `/admin/atelier/mcdf` |

Each is added the way AGENTS.md's "New admin tab" and "New admin page permission" say: `internal/permissions`, `ADMIN_PERMISSIONS`, the `AdminTab` union, `showAtelier`, a sidebar link, a lazy route. The Atelier section then lists Carrd Upload, Font Upload, Forms and MCDF Library.

## Feature 1: Forms

### Packages considered

| Package | What it offers | Why not |
|---|---|---|
| SurveyJS (`survey-core`, `survey-vue3-ui`, Creator) | Renderer, drag-and-drop builder, conditions, pages | Creator is commercial. Its CSS and variables would sit beside the theme tokens rather than under them. Its conditions are an expression language the Go server can't evaluate, so it couldn't validate a response the way the page showed it. |
| Vueform + Vueform Builder | Renderer (MIT) with conditions; builder | The builder is a separate commercial product. Same theme and validation problems. |
| Form.io (`formiojs`) | Renderer and builder, open source | Bootstrap-styled, heavy, and its custom logic runs through `new Function`, which the page's CSP refuses. |
| FormKit, JSON Forms | Schema renderers with conditions | No builder UI; the builder is most of the work. |

The shared packages standard also lists "a form library" under Don't use, in favor of plain form components. What the builder needs beyond what the app has is a JSON shape, two small rule sets (one in Go, one in TypeScript) and the builder's screens. `vue-draggable-plus` already moves patterns between categories on the Patterns page, which is the same move as a question between sections.

### The form's definition

A form's questions are one JSON document, versioned (`"v": 1`), held in a revision row. Every section, question and option has a **key**: 8 random characters the builder makes, never changed by an edit, and unique in the form. Answers and conditions name keys, so renaming a question or an option never breaks old answers.

```json
{
  "v": 1,
  "sections": [
    {
      "key": "s7k2m9qa", "title": "About your character", "description": "",
      "questions": [
        { "key": "q4x8p2nd", "type": "character", "label": "Who are you?", "help": "", "required": true },
        { "key": "q9b3t6we", "type": "single_choice", "label": "Have you posed before?", "required": true,
          "options": [{ "key": "o1f5r8ks", "label": "Yes" }, { "key": "o2h7v3lc", "label": "No" }] },
        { "key": "q3m6y1zu", "type": "long_text", "label": "Tell us about it", "required": false,
          "settings": { "maxLength": 2000 },
          "showIf": { "match": "all", "rules": [{ "question": "q9b3t6we", "op": "equals", "value": "o1f5r8ks" }] } }
      ]
    }
  ]
}
```

**Question types (v1):**

| Type | Shows as | Answer stored | Settings |
|---|---|---|---|
| `short_text` | one-line input | string | max length (to 500), placeholder |
| `long_text` | text area | string | max length (to 5,000) |
| `number` | number input | number | min, max, whole numbers only |
| `single_choice` | radio buttons | option key | options |
| `dropdown` | select | option key | options |
| `multi_choice` | checkboxes | list of option keys | options, fewest and most picks |
| `yes_no` | two radios | true or false | |
| `scale` | a row of radios, 0/1 to N | integer | from 0 or 1, to 2-10, a label at each end |
| `date` | date input | `YYYY-MM-DD` | earliest, latest |
| `character` | name + WorldPicker | `{name, world}` | the app's one way to record a participant |
| `statement` | Markdown text between questions | nothing | |

Every question has a label (required), help text (optional, Markdown), and required. Options are reordered by drag and by Up and Down, like questions.

**Conditions ("show this only when..."):** a question or a whole section may carry `showIf` (left out when there is none; the API can't mark a nested object nullable): rules joined by all or any. A rule names a question **earlier in the form** (in an earlier section or above it in the same one), which keeps conditions free of loops and lets one pass in form order decide what shows. A hidden question counts as unanswered, so a chain (C shows when B is answered, B shows when A is "Yes") works.

| Operator | Applies to |
|---|---|
| is answered, is not answered | every type that takes an answer |
| equals, does not equal | single choice, dropdown, yes/no, number, scale, date, short text (ignoring case) |
| includes, does not include | multiple choice |
| more than, less than, at least, at most | number, scale, date |

**Limits:** 50 sections, 200 questions, 50 options to a question, 10 rules to a condition, 256 KiB to the definition.

### One rule, two implementations

`internal/forms` (pure Go, no database) decides:

- **a definition is valid**: keys unique and well formed, every type and setting known, every rule naming an earlier question with an operator its type takes and a value that fits (an option key of that question, a number, a date), within the limits. A problem is a 422 whose location is the path (`body.definition.sections[1].questions[2].showIf.rules[0].question`), which the builder highlights on that question.
- **what shows**, given the answers: `Visible(definition, answers) map[key]bool`, one pass in order.
- **a response is valid**: answers to hidden questions are dropped, required applies only to visible questions, each answer fits its type and settings, unknown keys are refused.
- **what a response reads as** in the table and the exports, from the revision it was answered under.

`frontend/src/lib/formLogic.ts` mirrors the visibility and answer checks so the page shows and checks as the server will (as raffle pricing is mirrored). Both test suites read one fixture file, `backend/internal/forms/testdata/visibility.json` (a definition, answers, and what shows), so the two can't drift apart unnoticed.

### Tables (migration 00093)

| Table | Columns |
|---|---|
| `forms` | `id` AUTOINCREMENT, `title`, `description` (Markdown, shown above the first section), `confirmation` (Markdown, shown after sending), `status` (`draft`/`open`/`closed`; a draft opens from no link), `available_from`/`available_to` (NULL = no limit, as a raffle's), `max_responses` (0 = no limit), `revision_id` (the current revision), `link_generation` (bumped by each new link), `link_hash` (UNIQUE when set), `link_sealed`, `created_at`, `updated_at` |
| `form_revisions` | `id`, `form_id` (FK, cascade), `number`, `definition` (`CHECK (json_valid(definition))`), `created_at`; UNIQUE (`form_id`, `number`) |
| `form_responses` | `id` AUTOINCREMENT, `form_id` (FK, cascade), `revision_id` (FK), `answers` (JSON object keyed by question key, `CHECK (json_valid(answers))`), `submitted_at` |

`max_responses` is held inside the write: the response is inserted, then counted, in one `beginImmediate` transaction (the database standard's rule), so two people sending the last place at once can't both land.

### API (huma, `internal/api/forms.go`, `db/queries/forms.sql`)

As built in phase 2. Staff (`atelier-forms`):

| Operation | Method and path | Notes |
|---|---|---|
| `list-forms` | `GET /forms` | `{forms}`, newest first, each with its response count and `refusal` (why it takes no responses now: `draft`, `closed`, `upcoming`, `ended`, `full`, or empty) |
| `create-form` | `POST /forms` `{title}` | 201: a draft with one empty section; the page then lands on it |
| `get-form` | `GET /forms/{id}` | the form, its current definition and revision number, its link (unsealed; null when this server's key can't open it) |
| `update-form` | `PUT /forms/{id}` | title, description, confirmation, window, max responses |
| `change-form` | `PATCH /forms/{id}` `{status}` | draft, open or closed, as the festival map's publish step is apart from its form |
| `save-form-definition` | `PUT /forms/{id}/definition` `{definition, revision}` | 409 when `revision` is no longer current (another console saved); a new revision only when the definition changed; 422 with the path to the problem; a type change on a question with answers is a 422 at its `type`, judged against the current revision |
| `duplicate-form` | `POST /forms/{id}/duplicate` | 201: "(Copy)", a draft, the same questions and settings, no link, no responses, no window |
| `delete-form` | `DELETE /forms/{id}` | its responses go with it (the dialog says how many) |
| `make-form-link` | `POST /forms/{id}/link` | 201 `{link}`: a new link, ending the old one; a 500 without a seal key |
| `delete-form-link` | `DELETE /forms/{id}/link` | no link at all |
| `list-form-responses` | `GET /forms/{id}/responses` | the table as the server reads it (`forms.Table`): `columns` (key, label, section, removed) and `responses` (id, submitted, revision, `cells` by key). Built server-side rather than sending each revision's questions, so the page and both exports can't read an answer differently |
| `delete-form-response` | `DELETE /forms/{id}/responses/{responseId}` | |
| `delete-all-form-responses` | `DELETE /forms/{id}/responses/all` | `{deleted}`, named as `delete-all-cards` and `delete-all-winners` are |
| `export-form-responses` | `GET /forms/{id}/responses/export?format=csv\|xlsx` | a file download, `no-store` |

Public, each checking the session's grant (a 404 without it, as for a form that isn't there):

| Operation | Method and path | Notes |
|---|---|---|
| `get-public-form` | `GET /forms/{id}/public` | its own type: title, description, window, `refusal` and `refusalMessage`, and while it takes responses its definition and `revision`. Never the link, counts or confirmation before sending. `no-store`: it depends on the session |
| `send-form-response` | `POST /forms/{id}/responses` `{revision, answers, turnstileToken}` | Turnstile, `FormSubmitLimit` (20 per address in 10 minutes, every try counted), a 256 KiB body; 409 when it takes no responses or `revision` is no longer current (the page reads the form again and keeps the answers by key); answers 201 with the confirmation. Publishes `resource_changed` `forms` itself |

`adminMutationResource` maps `forms` to `resource_changed` `forms` (the public response excepted), so open Forms pages read again after any staff change. `max_responses`, the status, the window, the grant and the revision are all checked inside the response's write transaction (`BEGIN IMMEDIATE`), so the last place can't be taken twice.

### Admin page

The Raffles manager's shape (as every admin manager has, by the owner's word of 2026-11-29), from the shared components:

- **List:** open and draft forms as cards (title, status badge, response count, the window if any); closed forms in a searchable, paginated DataTable with View, Copy and Delete. "New Form" opens a dialog asking only the title, then lands on the form.
- **A form's page:** SubPageHeader with Copy Link, New Link, Open or Close, Duplicate, Delete; a view switch (`.toggle-btn`) between **Questions**, **Responses** and **Settings** (the form fields of `update-form`, built from FormSection and FormField).
- **Questions (the builder):** sections as panels, in order, each holding its questions as cards.
  - A section and a question each have a drag handle and Move Up / Move Down buttons (the accessibility standard asks a key and button alternative to every drag). A question drags between sections (`vue-draggable-plus` with a shared `group`, as the Patterns page moves a pattern between categories).
  - A question card shows its label, type and badges (required, has a condition); opening it shows its editor inline: label, help, type, required, its options (draggable, with Up and Down), its settings, and **Show this question only when...**, a rule editor offering only earlier questions and only the operators and values each takes.
  - A move that would leave a rule naming a later question isn't dropped silently: the card is flagged and Save explains, the server's 422 being the backstop.
  - Add Question (a type picker) at the foot of each section, Add Section at the foot of the form, Duplicate and Delete on each.
  - **Preview** opens the public renderer in a dialog, every section on one page and the conditions working, sending nothing.
  - One **Save**, with unsaved changes marked and a prompt before leaving the page with them.
- **Responses:** a DataTable: Submitted, then a column per question in the form's current order, then removed questions as "(removed) Label" columns, which a toggle shows. A row opens the whole response in a dialog, section by section, for long answers. Search, paging, a select box per row for Delete Selected, Delete All. **Export CSV** and **Export Excel** in the table's toolbar download every response.

Naming in code: the `ui/` primitives already own `FormField`, `FormSection`, `FormRow` and `FormActions`, so this feature's components carry longer prefixes: `FormsTab`, `FormBuilderCanvas`, `FormBuilderQuestion`, `FormBuilderCondition`, `FormResponsesTable`, and the shared renderer `FormRenderer` (public page and preview).

### Public page

`/forms/:id` (`FormView`, lazy), reached through the link's redirect.

- The title and description, then every section on the one page (decision 2), each a FormSection at level 3 under the page's `h2` with a FormField per question, so themes style it with no new tokens. `statement` blocks render through the Markdown renderer.
- A section or question whose condition isn't met isn't shown, and appears or goes as the answers change (`lib/formLogic.ts`'s `visible`, run on each change). Since a condition names only earlier questions, what appears or goes is always below the answer that changed it, so nothing above the visitor moves. An answer to a question that goes is kept on the page, in case it comes back, and is never sent: the page sends only what shows, and the server drops the rest anyway.
- Turnstile and Send at the foot of the page. Send checks every question that shows, the way the server will; each problem is shown beside its question, and focus moves to the first. Then the confirmation, and "Send another response" starts afresh.
- A closed, not-yet-open, ended or full form says which, and shows no questions. Without a grant: "This form opens from its link."
- Nothing is saved on the device, so answers stay off shared computers; a reload starts the form again.

### Exports

Both formats come from one Go function that turns the responses into a header row and string rows (`forms.Table`), then two writers:

- **CSV:** RFC 4180, a UTF-8 byte order mark, and an apostrophe before a cell starting with `=`, `+`, `-`, `@`, a tab or a carriage return (the security standard's rule, tested, as `DataTable.vue` does in the browser).
- **XLSX** (`internal/xlsx`, decision 3): one sheet named after the form, inline strings (so no cell is ever a formula), the header bold and frozen with a filter on it, column widths from the longest value up to a cap, Submitted as a real date cell. Tested by reading the archive back; opened once in Excel, LibreOffice and Google Sheets before release.
- Cells: a choice reads as its label from the response's revision, multiple choice as "A; B", yes/no as Yes or No, a character as "Name @ World" (`model.ParticipantLabel`), a hidden or skipped question as empty. File name: `<form title> responses <date>.csv` / `.xlsx`.

## Feature 2: The MCDF library

### What comes from Kindred Nights

Kindred keeps its staff MCDFs in the owner's OneDrive (`internal/onedrive`, about 3,000 lines with its tests, live since 0.51.0). Its design carries over whole; the files are copied and adapted, not shared (shared-tooling holds tooling, not app code):

| Kindred | Here |
|---|---|
| `onedrive.go`: connect with PKCE, disconnect, status, `Available` | Same; the owner check becomes `APPSUITE_OWNERS` with a session (decision 10); Settings becomes the MCDF page |
| `token.go`: one renewal at a time, a rotated refresh token saved only over the one it replaces | Same; Kindred's `owned.State` goroutine becomes a mutex with the renewal on the service's context, the app's usual pattern |
| `seal.go` | Becomes the app's sealer for `APPSUITE_SEAL_KEY`, with purpose labels for each kind of sealed value |
| `graph.go`: calls with Retry-After, the app folder, folders, upload sessions in 320 KiB multiples, `permanentDelete` falling back to the recycle bin, free space, download addresses | Same, plus streaming a piece straight through (below) |
| `check.go`: the daily check | Same jobs, on the app's `runScheduler` (below) |
| `names.go`, `mcdf/name.go`: the names OneDrive takes | Same, for folder and file names |
| `onedrivetest`: a fake Microsoft at Graph's paths | Same, for the Go tests and, if it runs as a process, the end-to-end run; it learns `createLink` and deleting a permission |
| The one view-only share link, made by hand in OneDrive and pasted on Settings (`SetShareURL`) | One per folder, made by the app through Graph (decision 7, [below](#folder-links)); the paste stays only as the fallback |
| Per-member folders and NSFW subfolders, Phase 14's move, the plugin upload, the audit log | Left out |

### The Microsoft app, once (the owner)

**Done 2026-12-07:** the owner registered the app (steps 1-4, the redirect URI and the three permissions as listed, confirmed by the owner) and put `APPSUITE_ONEDRIVE_CLIENT_ID` and `APPSUITE_ONEDRIVE_CLIENT_SECRET` in `/etc/senpan/senpan.env`, each on a line of its own with the file ending in a newline (checked the same day, the values unread). Version 5.17.0 doesn't read them. The client secret expires on **2028-12-06**, which `docs/ops.md`'s OneDrive section records when it is written (phase 5). Left: step 5, once 5.19.0 is deployed.

As Kindred's `docs/ops.md` has it, with the names changed. In the Microsoft Entra admin center, signed in with the Microsoft account whose OneDrive keeps the library:

1. App registrations, New registration: name **Senpan** (the consent screen shows it, and OneDrive names the app's folder after it: `Apps/Senpan`), Personal Microsoft accounts only, redirect URI (Web) `https://apps.senpan.cafe/api/v1/onedrive/callback`, exactly.
2. The Application (client) ID goes in `APPSUITE_ONEDRIVE_CLIENT_ID`.
3. Certificates & secrets: a client secret of 730 days; its Value goes in `APPSUITE_ONEDRIVE_CLIENT_SECRET`, and its expiry date in `docs/ops.md`.
4. API permissions: remove User.Read; add Microsoft Graph, Delegated: `Files.ReadWrite.AppFolder`, `Files.ReadWrite` and `offline_access`, and nothing else. `Files.ReadWrite` is what deletes past the recycle bin and reads the drive's free space on a personal account (Kindred's finding of 2026-12-05); it opens every file in that OneDrive, and the app uses it for those two alone.
5. On the MCDF Library page, an owner presses Connect and signs in with the same account.

If this is the same Microsoft account as Kindred's, the two apps' folders sit side by side (`Apps/Kindred Nights`, `Apps/Senpan`) and share the drive's free space; the 20 GiB is Senpan's own limit within it.

### OneDrive layout

`Apps/Senpan/<folder name>/` holds each upload as `<name>.mcdf` and its screenshot beside it as `<name>.png` (or `.jpg`), where `<name>` is the uploaded file's name without `.mcdf`, made safe for OneDrive. A name already in the folder is numbered by OneDrive (`conflictBehavior: rename`), and the screenshot takes the MCDF's final name. Renaming a folder on the page renames it in OneDrive. The app changes or deletes only files its records hold; a file put in the folder by hand is listed nowhere and left alone.

### Folder links

Decision 7: each folder has a view-only share link, the kind Kindred's owners make by hand for its one library folder ("Anyone with the link, Can view"). Here the app makes it, one per folder:

- **Made with the folder:** `create-mcdf-folder` makes the OneDrive folder, then asks Graph for its link (`POST .../items/{folder}/createLink` `{"type": "view", "scope": "anonymous"}`), keeping the link sealed and the permission's id beside it. When Microsoft refuses (sharing turned off on the account, or a connection without `Files.ReadWrite`), the folder is still made, and the page says it has no link yet and offers **Make Folder Link**.
- **Replaced on demand:** **New Folder Link** deletes the old permission at Microsoft (so the old link stops working at once) and makes a new one; it is also how a folder gets its first link after a refusal. `createLink` hands back the existing link when one of the same kind is there, which is why the old one is deleted first.
- **What it opens:** the folder in OneDrive on the web, for anyone holding the link, signed in or not: every MCDF and screenshot in that folder, to view and download, outside the app. The page says so beside Copy Folder Link and in New Folder Link's dialog, as Kindred's ops guide says of its own: the link stays among staff, and a link passed on is replaced.
- **What keeps it:** a rename keeps the link (it names the folder's item, not its path); deleting the folder ends it with the folder. The daily check notes a link removed by hand in OneDrive, and the page then offers a new one.
- **The fallback:** if `createLink` can't be had under these permissions at all (checked on the owner's account before building on it), each folder takes a link pasted from OneDrive's Share, checked as Kindred's Settings checks its one (`https://1drv.ms/` or `https://onedrive.live.com/`), and New Folder Link becomes a field.

### Tables (migration 00094)

| Table | Columns |
|---|---|
| `onedrive` | one row: `token` (sealed refresh token), `connected_at`, `connected_by` (FK users, SET NULL), `drive_id`, `folder_id` (the app folder), `full_access`, `checked_at`, `free_bytes`, `error` (as Kindred's after its migration 81) |
| `mcdf_folders` | `id` AUTOINCREMENT, `name` (UNIQUE ignoring case, 1-100), `item_id` (UNIQUE), `share_sealed` (the view-only link, sealed; '' for none), `share_permission_id` (the link's permission at Microsoft, to delete it; '' for none), `share_missing` (1 when the daily check found the link removed by hand), `created_at` |
| `mcdf_links` | `id` AUTOINCREMENT, `folder_id` (FK, cascade), `label` (1-100), `token_hash` (UNIQUE), `token_sealed`, `uploads_open` (0/1, the "disable uploading" switch), `created_at`, `last_used_at` |
| `mcdf_uploads` | an upload under way: `id`, `folder_id` (FK, cascade), `link_id` (FK, cascade: revoking a link ends its uploads), `file_name`, `file_modified`, `bytes`, `session` (the Graph upload address, sealed: it is a key to write that file), `received`, `file_id` (set when the last piece lands), `started_at`, `updated_at` |
| `mcdf_files` | `id` AUTOINCREMENT, `folder_id` (FK, cascade), `link_id` (FK, SET NULL) with `link_label` copied, `name`, `mcdf_item_id` (UNIQUE), `mcdf_bytes`, `screenshot_item_id`, `screenshot_bytes`, `thumbnail` (a random file name under `<data>/mcdf-thumbs/`), `comment` (to 2,000), `uploaded_at` |

**The 20 GiB** is checked inside the transaction that adds an upload: insert the `mcdf_uploads` row, then sum every file's two sizes and every upload's `bytes` plus 32 MiB for its screenshot, and roll back past the limit (409, "The library is full"). An upload holds its place from its first byte, so two at once can't overrun it. The page also refuses a file over 2 GiB, and when Graph answers 507 (the drive itself is full) the upload is refused with a 409 saying OneDrive has no room.

### The upload, a piece at a time

As Kindred's, with one change for the droplet's memory: a piece is **streamed** to Microsoft as it arrives rather than read into memory first.

1. The page (`/mcdf-upload/:id`) shows the folder's name, the link's label and the rules: the `.mcdf` file, a PNG, JPEG or WebP screenshot up to 32 MB, a comment up to 2,000 characters. It checks the file's name, size and room before sending anything.
2. `start-mcdf-upload` `POST /mcdf-links/{id}/uploads` `{fileName, fileModified, bytes, turnstileToken}`: the grant, an open link, Turnstile, `McdfUploadLimit` per address, the room check, then a Graph upload session in the folder. Answers `{id, received, pieceBytes}`. The same file chosen again in the same browser (name, size and modified time match an upload of this link under way) carries on from what OneDrive has.
3. `send-mcdf-piece` `PUT /mcdf-uploads/{id}?offset=` with the raw bytes (`application/octet-stream`), 30 MiB a piece (96 of Graph's 320 KiB units, Kindred's size), `MaxBodyBytes` one piece and `BodyReadTimeout` 10 minutes (the server's own `ReadTimeout` is 30 seconds). The first piece must begin with the MCDF file's signature (to confirm against a real file), so the type is judged from its bytes. A lost answer is safe to repeat; a piece out of order is a 409 with where to carry on. The page shows progress and retries a failed piece with back-off.
4. `finish-mcdf-upload` `POST /mcdf-uploads/{id}/finish` (multipart: screenshot, comment): the screenshot is judged and re-encoded by `uploads.CheckImage` (EXIF dropped), put beside the MCDF under its final name, and scaled to the thumbnail (`golang.org/x/image/draw`, already a dependency). One screenshot at a time is re-encoded (a semaphore), since the unit's memory cap was set from one 40-megapixel check at once. The row moves to `mcdf_files`; `resource_changed` `mcdf` is published. The page says it arrived and offers another.
5. `cancel-mcdf-upload` `DELETE /mcdf-uploads/{id}` ends it at Microsoft too.

Each upload operation checks the session's grant for its link and that the upload is that link's. The pieces are raw bytes rather than multipart, which the API standard asks of an upload: a departure for AGENTS.md, with the reason that Graph's upload session takes raw byte ranges and a resumable upload needs them in order. `adminMutationResource` must not map `mcdf-uploads`, or every piece would tell every staff page to read again.

Cloudflare takes 100 MB to a request and Apache 1 GiB by default, so a 30 MiB piece passes both; the vhost gets an explicit `LimitRequestBody` on `/api/v1/mcdf-uploads/` (48 MB, as Kindred's).

### API for staff (`atelier-mcdf`)

| Operation | Method and path | Notes |
|---|---|---|
| `get-mcdf-library` | `GET /mcdf-library` | everything the page shows, in one read: the connection, the bytes used and the limit, each folder with its files and links |
| `create-mcdf-folder` | `POST /mcdf-folders` `{name}` | makes the OneDrive folder at once, then its view-only link; 503 while OneDrive isn't connected. A refused link leaves the folder made, without one |
| `make-mcdf-folder-link` | `POST /mcdf-folders/{id}/share-link` | a folder's view-only link: made when it has none, replaced (the old one ended at Microsoft) when it has one |
| `update-mcdf-folder` | `PATCH /mcdf-folders/{id}` `{name}` | renames it in OneDrive too |
| `delete-mcdf-folder` | `DELETE /mcdf-folders/{id}` | ends its uploads, deletes the OneDrive folder and everything in it, its thumbnails and rows; answers whether Microsoft sent it to the recycle bin instead |
| `create-mcdf-link` | `POST /mcdf-folders/{id}/links` `{label}` | 201 with the link's URL |
| `update-mcdf-link` | `PATCH /mcdf-links/{id}` `{label?, uploadsOpen?}` | pausing a link stops new uploads and pieces; an open page says uploads are paused |
| `delete-mcdf-link` | `DELETE /mcdf-links/{id}` | revoked: the link and its uploads under way end; the files it brought stay |
| `download-mcdf-file` | `GET /mcdf-files/{id}/download` | 302 to Microsoft's download address (a navigation, so the page's policy is untouched) |
| `get-mcdf-screenshot` | `GET /mcdf-files/{id}/screenshot` | the full screenshot read from OneDrive through the server, `private`, so the policy names no Microsoft host |
| `get-mcdf-thumbnail` | `GET /mcdf-files/{id}/thumbnail` | the droplet's copy, `private`, a day's cache |
| `delete-mcdf-file` | `DELETE /mcdf-files/{id}` | both files in OneDrive, the thumbnail and the row |
| `get-onedrive`, `connect-onedrive`, `onedrive-callback`, `disconnect-onedrive` | `GET /onedrive`, `GET /onedrive/connect`, `GET /onedrive/callback`, `DELETE /onedrive` | the connection; connecting and disconnecting are an owner's, with a session |

Public, with the grant: `get-public-mcdf-link` `GET /mcdf-links/{id}/public` (the folder's name, the label, whether it takes uploads, the limits, the piece size; never the folder's contents or the library's totals), and the upload operations above.

### Admin page

Kindred's MCDFs page as the model: one fold per folder, each holding a table.

- **Top:** the OneDrive panel (connected, by whom and when; full access or app folder only; free space; last checked; the last error in words, as Kindred's Settings has them; Connect or Disconnect for an owner), and a meter: "6.2 GB of 20 GB used".
- **Toolbar:** search (folder, file name or comment) and **New Folder** (a dialog asking the name).
- **A fold per folder:** its header a button (`aria-expanded`) with the name, "8 files · 3.1 GB · 2 links", and Open Folder (its view-only link, in a new tab), Copy Folder Link, Links, Rename and Delete at its right end; New Folder Link sits in the Links dialog, below the upload links. A folder with no view-only link shows Make Folder Link in place of the first two. Open, a DataTable of its files: the thumbnail (a `.zoom-thumb` opening the full screenshot in `ImageLightbox`), the file's name with its size under it, Uploaded, Via (the link's label), Comment (pre-line), and Download and Delete at the right end. Which folders are open lives in the URL, with the search, as the components standard asks of list state.
- **Links**, a dialog per folder: a DataTable of its links (label, made, last used, files brought, an Accepting Uploads switch, Copy Link, Revoke), and New Link (asks the label, then shows the link to copy).
- **Not connected:** the page still lists everything from the database, says why nothing can be uploaded, downloaded or deleted, and links an owner to Connect.

The fold is the second of its kind: the festival dashboard's `FestivalDashSection` already folds under its heading. By the second-occurrence rule, its fold becomes a shared `ui/` component (`FoldSection`) that both use.

### The daily check

`RunOneDriveScheduler` on `runScheduler`, once a day and at start, and nudged when an owner connects:

- renews the sign-in (reaching Microsoft daily keeps it from lapsing) and records the drive's free space;
- puts a folder or file back under its name when it was renamed by hand, and drops the record of a file deleted by hand in OneDrive (with a log line);
- notes a folder whose view-only link was removed by hand in OneDrive (`share_missing`), for the page to offer a new one;
- gives up uploads untouched for a day, ending their sessions at Microsoft, which frees their reserved room;
- makes a missing thumbnail again from the screenshot in OneDrive, and deletes thumbnails no record names.

A refused sign-in is dropped (an owner connects again), a refused app secret is said on the page (make a new one), anything else waits for the next day, all as Kindred's.

### Ops and deploy

- Env: `APPSUITE_ONEDRIVE_CLIENT_ID`, `APPSUITE_ONEDRIVE_CLIENT_SECRET`, `APPSUITE_SEAL_KEY` (made by the deploy). Without the first two, the page says OneDrive isn't set up and nothing reaches Microsoft; forms still work. Without the key, no link of either kind can be made (the pages say so) and OneDrive stays off.
- `scripts/deploy.ps1` makes the seal key on the host when the env file lacks it, first ending the file with a newline (Kindred's 2026-12-01 lesson: a key appended to the secret's line broke both).
- The data folder gains `mcdf-thumbs/`, in the uploads backup (small, and slow to remake).
- The MCDFs themselves are in no backup of the droplet's: they live in OneDrive alone, and a delete from the page is for good (or 30 days in the recycle bin without `Files.ReadWrite`). The page's Delete dialogs say so.
- Memory: streaming keeps a piece out of memory, and the one-at-a-time screenshot check keeps the worst case where the unit's `MemoryMax=384M` was measured. Measure the peak again with an upload under way before release, and correct the AGENTS.md departure if it moves.
- `docs/ops.md`: an OneDrive section (the Microsoft app, connecting, what each error means, the secret's expiry), the data folder's new folder, and Upgrading to the release.

## Phases

Each phase lands on `main` with `task check` green. Forms ships first and alone: it needs no Microsoft account.

1. **Groundwork** (built 2026-12-07): the sealer and `APPSUITE_SEAL_KEY` (the deploy step, the dev key file), the link opener and session grants (`internal/links`, `server/links.go`; each feature registers its own prefix and lookup), `linkOpenLimiter`, the `/link` page, the service worker's denylist with its end-to-end test, log redaction and the vhost's log exclusion.
2. **Forms, server** (built 2026-12-07): migration 00093, `internal/forms` with its tests and the shared fixture (`forms.Settings` became `QuestionSettings`, since the API has a `Settings` schema), `db/queries/forms.sql`, the operations, the CSV writer and `internal/xlsx`, `task gen`. AGENTS.md and API.md took the packages, tables and operations with the code.
3. **Forms, front end** (built 2026-12-08): the store, the Forms page (manager, builder, responses, settings), `FormRenderer` and the public page, `lib/formLogic.ts` on the shared fixture, specs with axe for every component and state, and an end-to-end run: make a form with a condition, open its link, answer both ways, see the responses, export both formats.
4. **Release 5.18.0** (Forms, written 2026-12-08): CHANGELOG, AGENTS.md (routes, the admin tab and its permission, the Atelier list; the tables, packages and link rules came with phases 1 and 2), PLAN.md and docs/decisions.md, docs/ops.md (the seal key; Upgrading to 5.18.0: the vhost and the key, both by the deploy).
5. **MCDF, server** (built 2026-12-08): the OneDrive package from Kindred, adapted; migration 00094; the operations; the scheduler (`runNudgedScheduler`, nudged when an owner connects); the thumbnails; tests over `onedrivetest`, including a resumed upload, a full library, two uploads racing for the last room, a revoked link mid-upload and a refused sign-in. Kindred's finding of 2026-12-07 came with it: an upload session is opened without the file's size, which a personal OneDrive refuses, and the fake refuses one that names it. `start-mcdf-upload` answers 200 for a new upload and one carried on alike; the comment is optional; `McdfUploadLimit` is 30 starts per address per 10 minutes. AGENTS.md, API.md and docs/ops.md (the OneDrive section, the env file, the secret's expiry, the data folder, the vhost's limit, the backups) took it with the code; the CHANGELOG takes it at the release, with the pages.
6. **MCDF, front end** (built 2026-12-08): `FoldSection` from `FestivalDashSection`, the MCDF Library page, the upload page with progress and resume, specs with axe, and an end-to-end run of the not-connected page (and of an upload, if the fake Graph runs beside the test server). The fake Graph runs only inside the Go tests, so the end-to-end run covers the two pages without OneDrive (the library page saying why, the upload page without its link); the piece loop, its retries at the same offset and the finish are held by the store and page specs. `UploadProgress` came out of the Images page for both, `apiUpload` sends raw bytes by PUT and carries `Retry-After`, and the two 409s a piece answers when it isn't where OneDrive stands now say to choose the same file again.
7. **Release 5.19.0, then the owner's part** (released and checked 2026-12-08): CHANGELOG, PLAN.md and docs/decisions.md (decisions 6 to 10), docs/ops.md (Upgrading to 5.19.0). The release comes first, since the deploy ships only a tagged release; what the owner's check finds goes into 5.19.1. The owner's part: the Entra app and the two env lines (done 2026-12-07), then deploy, Connect, make a folder and a link, send a real MCDF through it from another browser, download it, delete it, and read the service's memory during the upload, all as Upgrading to 5.19.0 lists them. The real upload also settles two items below: the MCDF signature (a real file refused as not an MCDF is a 422 on its first piece) and whether the account allows an anonymous view link (the new folder has its link or not). Uploads worked on the owner's OneDrive and the new folder got its view-only link, which settles both, and the service's peak over the 0.6 hours after the deploy, the upload included, was 113.4 MiB, well under the cap's measured worst case, so the AGENTS.md departure stands.

## To check while building

- The MCDF file signature for the first piece's check: read a real `.mcdf`'s first bytes before relying on it. Settled 2026-12-08: a real MCDF went through on the live site.
- `createLink` with an anonymous view link on the owner's personal account, under these permissions (decision 7), tried once before phase 5 builds on it: Microsoft's page for the permission it needs, and whether the account allows "Anyone" links. If not, the fallback in [Folder links](#folder-links). Settled 2026-12-08: the owner's account allows them, and a folder made on the live site got its view-only link.
- The XLSX in Excel, LibreOffice and Google Sheets.
- An Entra redirect URI for a local server (`http://localhost:8080/...`) is optional: the tests use the fake, and Kindred connects only on the droplet.

## Noticed while planning

Garapon and stamp-card links keep their token in the page's address, and Apache's access log keeps those paths: the security standard asks for the redirect into a session and the log exclusion this plan gives the new links. AGENTS.md lists no gap there; the owner may want it recorded under "Not yet meeting the standards", or the old links moved onto the new routes after these features ship.
