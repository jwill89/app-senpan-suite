# Senpan App Suite - API

The HTTP API is on [huma](https://huma.rocks) (release 5.0.0, [`plans/release-c.md`](plans/release-c.md)), on the shape shared-tooling's standards give an API ([`shared/standards/api-and-realtime.md`](shared/standards/api-and-realtime.md)), as Kindred Nights and Home Library have it.

## The document

- The operations on huma live under **`/api/v1`**, registered in [`backend/internal/api`](backend/internal/api/), one file per domain.
- huma generates their **OpenAPI 3.1** document from the code: every operation's inputs and outputs are Go types, so the document can't drift from them. It is committed as [`frontend/src/api/openapi.json`](frontend/src/api/openapi.json), and the SPA's types are generated from it into `frontend/src/api/schema.d.ts` (openapi-typescript); `frontend/src/api/client.ts` is the client (openapi-fetch). Neither generated file is edited by hand.
- After an API change, regenerate both and commit them with it:

  ```bash
  task gen   # go run . openapi, then openapi-typescript and Prettier
  ```

  CI's `generated` job, and `task check`, run the same and fail on a difference.
- The server tests hold every documented 2xx answer to the document (`internal/api/apitest`): a test that calls an operation fails if the answer isn't one the document declares.

Nothing under `/api/` is registered by hand any more: `routes()` in `backend/internal/server` holds the HTTP shell only. The Dalamud plugin's client is generated from the same document (NSwag, `plugins/SenpanCompanion/nswag.json` into `Api/SenpanApi.g.cs`, also by `task gen`), so the SPA and the plugin read the API as it declares itself.

## Errors

Every error under `/api` is an RFC 9457 problem details body (`application/problem+json`): `title`, `status`, a `detail` a person can read, and, for a failed validation, `errors` naming each field. That holds for huma's operations, a path or method the API doesn't have (404, or 405 with `Allow`), and a crash (a generic 500).

A failed validation is a 422, each field named in `errors`; a state conflict is a 409 (a raffle that is closed, a winner changed by another console, a tea-room number taken, a type still used by announcements, a garapon with no draws left, a stamp already collected); an unknown or hidden item is a 404, and so is deleting one that isn't there. A body over an operation's size cap is a 413.

### Posting to Discord

An operation that posts to Discord (`post-affiliate`, `post-tea-room`, `send-announcement`, `publish-reading-list`, `approve-ema-plaque`, `post-ema-request`) declares the same three errors, and never answers 502:

| Status | When |
|---|---|
| 429 | Discord is rate-limiting; `Retry-After` says when to try again |
| 503 | Discord can't be reached, or didn't answer after the post may have gone out (the detail then says to check the channel before trying again) |
| 500 | The webhook isn't set, or Discord refused the post (a deleted webhook, a bad token); the detail carries Discord's message |

Publishing a reading list is a 409 when it has no items and a 408 when the request is canceled; when a post fails part-way, the detail says how far it got ("Posted N of M, then: ..."). The AniList lookup (`look-up-title`) fails the same way: 503, 429 or 500.

A Discord webhook is read and set through its own page: `GET`/`PUT /affiliates/webhook`, `/tea-rooms/webhook` and `/book-clubs/{club}/webhook` (`{ webhookUrl }`, empty for none), guarded by that page. An announcement type carries its own `webhookUrl`.

## Festival

Page keys are in brackets. A visitor's operation is public; where it is token-gated the unguessable token is the capability. A public write has its own rate limit (429 with `Retry-After`) and, where marked, a Cloudflare Turnstile check (403 "Bot check failed. Please try again."). A time a map or an ema day states is `{ label, start, end }`, `end` null when unstated.

| Operations | Notes |
|---|---|
| `list-garapons`, `create-garapon`, `get-garapon`, `update-garapon`, `delete-garapon`, `close-garapon`, `reopen-garapon` [`festival-garapon`] | `/garapons[/{id}[/close or /reopen]]`. A save replaces the prizes (exactly one grand prize, the first when none); linking a closed rally is a 409 |
| `create-garapon-player`, `delete-garapon-player` [`festival-garapon`] | `/garapons/{id}/players[/{playerId}]`. A link on a garapon that serves a rally also makes the paired stamp card, in one transaction; deleting a player who has drawn is a 409 while the garapon is open |
| `get-garapon-player`, `draw-garapon` | Public, by the drawing token: `/garapon-players/{token}[/draw]`. The draw takes no body; 409 when closed, out of draws or without prizes; 429 |
| `list-stamp-rallies`, `create-stamp-rally`, `get-stamp-rally`, `update-stamp-rally`, `delete-stamp-rally`, `close-stamp-rally`, `reopen-stamp-rally`, `list-stamp-rally-logs`, `update-stamp-rally-stamp`, `create-stamp-rally-card`, `delete-stamp-rally-card` [`festival-stamp-rally`] | `/stamp-rallies[/{id}[/close, /reopen, /logs, /stamps/{stampId} or /cards[/{cardId}]]]`. A `PUT` carries `stamps` and `prizes` (`[]` clears; a stamp id not on the rally, or a festival map that doesn't exist, is a 422) |
| `list-open-stamp-rallies` | Public, `no-cache` with an ETag: open rallies that take self-service sign-ups, inside their window |
| `sign-up-for-stamp-rally` | Public, Turnstile: `POST /stamp-rallies/{id}/sign-up`, 201 with the card token (and the drawing token, once, when a link was issued); 404 for a rally not open for sign-ups; 409 when closed or the name is already signed up |
| `look-up-stamp-cards` | Public: `POST /stamp-cards/lookup` with a name (and optionally a world), a whole-name match, an empty 200 on a miss; never returns a drawing token |
| `get-stamp-card`, `stamp-stamp-card` | Public, by the card token: `/stamp-cards/{token}[/stamp]`. A password matches in upper or lower case; one that matches no stamp is a 422 and counts against a guess limit; 409 for a stamp already collected or a stall that is closed, paused or out of hours. Each prize is `revealed` once the card is complete, and one that `requiresAllStamps` once the card holds every stamp too (a stamp out of reach for good keeps it hidden) |
| `list-festival-maps`, `create-festival-map`, `get-festival-map`, `update-festival-map`, `change-festival-map`, `delete-festival-map` [`festival-map`; the list and `get-festival-map` also `festival-ema`, `festival-gpose` and `festival-gil-lottery`] | `/festival-maps[/{id}]`. A `PUT` carries `stalls` (`[]` clears, a missing list is a 422); an occupant with `hideAffiliate` is sent to the public map with `affiliate` null, so it is named by its title, which it then needs (422 without one); `PATCH` sets the status (publishing without a base image is a 409); a shortcode is a 409 when taken and a 422 when all digits |
| `list-public-festival-maps`, `get-public-festival-map` | Public, `no-cache` with an ETag: `/festival-maps/public[/{idOrSlug}]`, published maps only, each with `publicPath`. Each occupant carries what runs at it now: `raffle`, `gposeBooth`, `gilLottery`, and `emaBoard`, the festival's open ema board when it is pinned there |
| `read-festival-dashboard` | Public: `POST /festivals/{idOrSlug}/dashboard` with the card token, drawing token, name and world this device holds (all optional); a token that doesn't belong to the festival is ignored. It carries the festival's open gpose booths whose sign-up window has begun with the visitor's own sign-ups (`gposeBooths`), and any other booth while the visitor's gpose there lasts (`open` false, no start times), and its gil lotteries anyone may see with the visitor's own entry (`gilLotteries`) |
| `list-ema-boards`, `create-ema-board`, `get-ema-board`, `update-ema-board`, `change-ema-board`, `close-ema-board`, `reopen-ema-board`, `delete-ema-board`, `list-ema-plaques`, `approve-ema-plaque`, `reject-ema-plaque` [`festival-ema`] | `/ema-boards[/{id}[/close, /reopen or /plaques[/{plaqueId}/approve or /reject]]]`. A save may pin the board to a stall of its festival (`occupantId`; one not on the festival is dropped). `PATCH` sets `artistAway` (only the fields sent change), which pauses the artist's requests and tells the festival's dashboard. Approving claims the plaque (a second approval is a 409), posts it to the day's Discord webhook and deletes the file |
| `list-public-ema-boards`, `get-public-ema-board`, `look-up-ema-plaques` | Public: `/ema-boards/public` lists the open boards of published festivals, and `/ema-boards/{id}/public` answers one as any visitor sees it (what it offers, its days and the one open now, never their webhooks; 404 for a closed board or one whose festival isn't published), each with `festivalName` and `festivalPath`, the festival a plaque or a request is sent through. `POST /ema-boards/{id}/lookup` with the whole name and world answers the board with the visitor's own plaques and whether they have one for the day open now; 429 (150 in ten minutes) |
| `complete-ema-request`, `reopen-ema-request`, `post-ema-request` [`festival-ema`] | `/ema-requests/{id}/complete, /reopen or /post`. A board's requests are among its `list-ema-plaques` rows (`kind` `artist`). `post` is multipart (`image`: PNG, JPEG, GIF or WebP judged from the bytes, at most 10 MB, never written to disk) |
| `submit-ema-plaque`, `request-ema-plaque` | Public, Turnstile: `POST /festivals/{idOrSlug}/ema-plaques` (multipart: `image` PNG, `characterName`, `world`, `turnstileToken`) and `…/ema-requests` (JSON with a `description`). 409 for a second plaque the same day, a day whose artist requests are full, a request while the artist is away, or no day open now |
| `list-gpose-types`, `create-gpose-type`, `update-gpose-type`, `delete-gpose-type` [`festival-gpose`] | `/gpose-types[/{id}]`: the site's list of gpose types (Solo, Couple...). A name another type has, ignoring case, is a 409, and so is deleting one a booth offers |
| `list-gpose-booths`, `create-gpose-booth`, `get-gpose-booth`, `update-gpose-booth`, `change-gpose-booth`, `close-gpose-booth`, `reopen-gpose-booth`, `delete-gpose-booth` [`festival-gpose`] | `/gpose-booths[/{id}[/close or /reopen]]`. `gposerName` names who takes the gposes (`Yao Shi` when left empty) and `turnDetails` is the Markdown a visitor is shown once their turn comes, until their sign-up is finished. `webhookUrl` is the Discord webhook its uploaded gposes are posted to ('' for none; 422 when it isn't a Discord webhook); only staff see it. `PATCH` sets `gposerAway` (only the fields sent change), which the booth's pages show as gposes on hold and which tells the dashboard of the festival it is filed under. `mode` is `basic` (`maxSignups` places in order, then a waitlist of `maxWaitlist`) or `timeslot` (start times every `slotStep` minutes inside its `windows`, with a waitlist beside them); each offered type carries its own `price` and, at a timeslot booth, `minutes`; `perPerson` is how many sign-ups one character may have waiting. `availableFrom` and `availableTo` are when visitors may sign up, as a raffle's (null for no limit; an end before the start is a 422). `examples` are the example gposes it shows, up to 12 image library paths in order, each once (422 otherwise), saved with the booth; the list leaves them out and names the first as `coverImage`, for the booth's card. A booth with sign-ups can't change its mode (409). Optionally filed under a festival and pinned to a stall, as a raffle is |
| `list-gpose-signups`, `change-gpose-signup`, `call-gpose-signup`, `delete-gpose-signup` [`festival-gpose`] | `/gpose-booths/{id}/signups[/{signupId}[/call]]`. The PATCH takes `status` (`waiting`, `completed`, `no_show`, `canceled`), `paid` and `slotStart` (a timeslot booth's, for someone waiting; 409 when the shoot doesn't fit inside an open time or overlaps a booking). At a basic booth a sign-up made a no-show or canceled keeps its place used (`placeKept`) unless the PATCH sends `freePlace` true, which frees it and moves the longest-waiting person on the waitlist into it; `freePlace` alone frees a place kept before. A deleted sign-up always frees its place, and a timeslot booth's slot is always freed. Each waitlisted sign-up at a timeslot booth lists `assignableStarts`, the times its shoot fits now, one under way included. A call sets `calledAt`, which alerts the person on their festival dashboard and booth page; only someone waiting can be called (409) |
| `upload-gpose-photo`, `post-gpose-photo`, `delete-gpose-photo` [`festival-gpose`] | `/gpose-booths/{id}/signups/{signupId}/photo[/post]`. The POST is multipart, one `image`: a PNG, JPEG or WebP of at most 32 MB, judged from its bytes (422 otherwise, 413 over the size), PNG and JPEG saved again without metadata. Only a completed sign-up takes one (409); an upload replaces the one before, and the answer is the sign-up with its `photoUrl` and `photoExpiresAt`, a day after the upload. At a booth with a webhook the upload posts the gpose there too (a copy over Discord's 10 MB as a JPEG, scaled down when it must be): `photoPosted` says whether it went, and a post that fails still saves the gpose. `POST .../photo/post` posts it again: 409 with no gpose, 500 with no webhook, and 429, 500 or 503 when Discord fails it. The DELETE takes it off before then (204, also when there is none). Deleting the sign-up or its booth deletes it too |
| `get-gpose-photo` | Public: `GET /gpose-photos/{token}`, the token being the capability (redacted in the logs). The gpose's bytes, `inline` with a file name after the character, `private` and cached no longer than its day; ranges and conditional requests are answered. A token that isn't one, a gpose replaced or deleted, or one past its day is a 404, the sweep deleting its file within a minute of the day's end. Every sign-up, staff's and the visitor's own, carries its `photoUrl` until then |
| `list-public-gpose-booths`, `get-public-gpose-booth` | Public, `no-cache` with an ETag: `/gpose-booths/public` lists the booths taking sign-ups (open, inside their window); `/gpose-booths/{id}/public` answers an open booth whose window has begun, with `takingSignups` false past its end (404 for a closed booth or one not open yet). Each with the places and waitlist room left, its window and `examples` (library paths) and, for one booth taking sign-ups, each type's free start times; never who signed up |
| `sign-up-gpose-booth` | Public, Turnstile: `POST /gpose-booths/{id}/sign-up` with the name, world, `typeId` and, at a timeslot booth, `slotStart` or `waitlist`. 201 with the sign-up and where it stands; 409 when the booth is past its window or full, the time was just taken, or the character already holds `perPerson` waiting sign-ups; 404 for a closed booth or one not open yet; 429 (15 in ten minutes) |
| `look-up-gpose-signups` | Public: `POST /gpose-booths/{id}/lookup` with the whole name and world, the visitor's own sign-ups, past the booth's window too; the pages read it every half minute while one waits; 404 for a closed booth or one not open yet; 429 (150 in ten minutes) |
| `list-gil-lotteries`, `create-gil-lottery`, `get-gil-lottery`, `update-gil-lottery`, `close-gil-lottery`, `reopen-gil-lottery`, `delete-gil-lottery` [`festival-gil-lottery`] | `/gil-lotteries[/{id}[/close or /reopen]]`. `entryMode` is `ticket` (tickets at `ticketPrice`, at most `maxTickets` each, 0 for no limit) or `single` (one entry each of `minGil` to `maxGil` gil, 0 for no maximum, every entry one chance). `winnerPercent` and `housePercent` must make 100 (422); the pot is `seedGil` and everything paid, split between `prize` (the winner's share, rounded down) and `houseCut`. Once a lottery has entries, a new mode or ticket price is a 409. Optionally filed under a festival and pinned to a stall, as a raffle is. Reopening makes a confirmed winner pending again |
| `list-gil-lottery-entries`, `add-gil-lottery-entry`, `settle-gil-lottery-entry`, `unsettle-gil-lottery-entry`, `delete-gil-lottery-entry` [`festival-gil-lottery`] | `/gil-lotteries/{id}/entries[/{entryId}[/settle or /unsettle]]`. Entries merge on the whole name and world; an addition is `tickets` or, in single mode, `gil` (a first single entry below the minimum is a 422, past the cap a 409), and `paid` pays it at once. Staff add entries whenever the lottery is open, inside its window or not. `settle` pays all of an entry, or up to `paid` (tickets or gil, in all) for a part payment, forward only. Only what is paid counts: an entry's `chances` are its paid tickets, or 1 once a single entry has paid the minimum. A closed lottery's entries can't change (409) |
| `pick-gil-lottery-winner`, `pick-another-gil-lottery-winner`, `verify-gil-lottery-winner` [`festival-gil-lottery`] | As a raffle's: a pick is weighted by `chances` and stays private until confirmed; `pick-another` names the winner it `replaces` (for one who isn't there) and `verify-winner` the `winnerEntryId` it confirms, a 409 when another console changed it; confirming closes the lottery and shows the winner publicly |
| `list-public-gil-lotteries`, `get-public-gil-lottery` | Public, `no-cache` with an ETag: `/gil-lotteries/public` (running now) and `/gil-lotteries/{id}/public` (running, or closed with its confirmed winner; one not open yet is a 404), with the pot, the prize and the chances, never the entries or a pending winner |
| `enter-gil-lottery` | Public, Turnstile: `POST /gil-lotteries/{id}/enter` with the name, world and `tickets` or `gil`, only while it runs. 201 for a new entry, 200 when it adds to one, with the entry and what is due; nothing reaches the pot until staff record the payment. 409 when closed or outside its window or past the cap, 422 under a single entry's minimum, 429 (20 in ten minutes) |
| `look-up-gil-lottery-entry` | Public: `POST /gil-lotteries/{id}/lookup` with the whole name and world, the visitor's own entry or `null`; 429 (150 in ten minutes) |
| `list-google-fonts` | Public, `no-cache` with an ETag: the family names read with the server's key, `[]` without one |

## Media

A multipart operation declares its parts: `files` (1 to 50) for the image library, Carrd and fonts, `image` for a cover or an ema plaque. The server judges a file by its bytes, never by its name or the browser's type. A multi-file upload answers 201 `{ uploaded, skipped }` (a refused file is in `skipped` with its reason) when at least one file was saved, and 422 with one error per file when none was. JPEG and PNG are re-encoded, which drops their metadata; GIF and WebP are checked and kept as sent. Upload names are kept, so a same-name upload replaces the file.

| Operations | Notes |
|---|---|
| `list-image-categories`, `list-images` [`system-images`, or any page that picks an image] | `/image-categories[/{dir}/images]` |
| `create-image-category`, `update-image-category`, `delete-image-category`, `upload-images`, `delete-image` [`system-images`] | `/image-categories[/{dir}[/images[/{name}]]]`. A blank `dir` on a `PATCH` keeps the folder; `bookclub`, `announcements` and `ema_plaques` are reserved (409); the upload is multipart, 64 MB |
| `list-carrd-projects`, `create-carrd-project`, `update-carrd-project`, `delete-carrd-project`, `list-carrd-files`, `upload-carrd-files`, `delete-carrd-file`, `create-carrd-folder`, `delete-carrd-folder` [`atelier-carrd`] | `/carrd-projects[/{folder}[/files or /folders]]`. A bad project name is a 404; a bad `path` (query or body) is a 422 |
| `list-fonts`, `upload-fonts`, `update-font`, `delete-font`, `rename-font-file`, `delete-font-file` [`atelier-fonts`] | `/fonts[/{base}]` and `/font-files/{name}`. A font write also sends `settings_changed` |
| `get-font-kit`, `get-font-file` | Public: `/fonts/pub/kit.css` and `/fonts/pub/f/{token}`, gated per font by its allowed sites (the `Origin`, or the `Referer` for Safari). `fonts.senpan.cafe/kit.css` and `/f/<token>` proxy to these |
| `upload-book-club-cover` [`bookclub-<slug>`] | `POST /book-clubs/{club}/covers`, multipart `image`, 5 MB, 201 `{ url }` (absolute); stored in `images/bookclub/` |

## Forms

A form's questions are one JSON document, its `definition` (format `v: 1`): sections holding questions, each section, question and option named by an 8-character key the builder makes and no edit changes, which answers and conditions name. A condition (`showIf`) names only questions above it. A save that changes the questions is a new revision (`revision`, numbered per form), and each response keeps the revision it answered. A form opens only from its link: `/f/<token>` grants the browser's session the form and redirects to its page, and the grant ends when the form gets a new link or none.

| Operations | Notes |
|---|---|
| `list-forms`, `create-form`, `get-form`, `update-form`, `change-form`, `delete-form`, `duplicate-form` [`atelier-forms`] | `/forms[/{id}[/duplicate]]`. A new form is a draft with one empty section. `PUT` saves its settings (title, description, confirmation, window, `maxResponses`, 0 for no limit) and `PATCH` its `status` (`draft`, `open`, `closed`). `refusal` says why it takes no responses now (`draft`, `closed`, `upcoming`, `ended` or `full`), empty when it takes them. A copy is a draft titled (Copy) with the same questions and settings, and no link, window or responses |
| `save-form-definition` [`atelier-forms`] | `PUT /forms/{id}/definition` with `{ revision, definition }`: a 409 when `revision` is no longer current; a problem is a 422 at its path (`body.definition.sections[1].questions[2].showIf.rules[0].question`); a question with answers can't change its type (422). A save that changes nothing makes no revision |
| `make-form-link`, `delete-form-link` [`atelier-forms`] | `/forms/{id}/link`: a new link (201 `{ link }`) or none, either ending what the old one granted. The link is kept sealed, so `get-form` gives it again (`link`, null when this server's key can't open it); a server without `APPSUITE_SEAL_KEY` makes none (500) |
| `list-form-responses`, `export-form-responses`, `delete-form-response`, `delete-all-form-responses` [`atelier-forms`] | `/forms/{id}/responses[/export, /all or /{responseId}]`. The list is a table: `columns` (the current questions, then the removed ones a response answered) and `responses`, each answer read against the revision it answered. `export?format=csv` or `xlsx` downloads the same, a cell a spreadsheet would read as a formula written as text |
| `get-public-form` | Public, for a session that opened the form's current link (any other gets a 404): its title, description and window, its `refusal` with a `refusalMessage`, and, while it takes responses, its `definition` and `revision` |
| `send-form-response` | Public, Turnstile, for a session that opened the link: `POST /forms/{id}/responses` with `{ revision, answers }`, 201 with the `confirmation`. Answers to questions not shown are dropped; a required answer missing, or one that doesn't fit its question, is a 422 at `body.answers.<key>`; a form taking no responses, or a `revision` no longer current, is a 409; 429 (20 in ten minutes) |

## MCDF Library

The MCDFs live in the owner's OneDrive, in the app's folder (`Apps/Senpan/<folder>/`), each with its screenshot beside it; the server keeps their records and a thumbnail of each screenshot. Anything that reaches Microsoft is a 503 while OneDrive isn't set up or connected (or Microsoft refuses the app's secret), a 503 with `Retry-After` while Microsoft is busy, and a 409 quoting Microsoft when it refuses. A folder opens to an uploader only from one of its upload links: `/u/<token>` grants the browser's session the link and redirects to `/mcdf-upload/<id>`.

| Operations | Notes |
|---|---|
| `get-onedrive` [`atelier-mcdf`] | `GET /onedrive`: whether the Microsoft app and the seal key are set, whether it is connected, by whom and when, `fullAccess` (`Files.ReadWrite` granted), the free space and last check, the check's last `error` in words, and `canConnect` (an owner signed in by a session) |
| `connect-onedrive`, `onedrive-callback` | `GET /onedrive/connect` and `GET /onedrive/callback`, pages the browser opens: 302 to Microsoft's sign-in (PKCE, asking which account), and back to `/admin/atelier/mcdf?onedrive=` `connected`, `denied`, `failed`, `forbidden` (not an owner), `otherdrive` (the library's folders are in another OneDrive) or `unset`. Nobody signed in is sent to sign in first |
| `disconnect-onedrive` | `DELETE /onedrive`, an owner with a session (403 otherwise): forgets the sign-in, 204. The records stay |
| `get-mcdf-library` [`atelier-mcdf`] | `GET /mcdf-library`: the page in one read, the connection, `usedBytes` of `limitBytes` (20 GiB: every MCDF and screenshot, and every upload under way with 32 MiB for its screenshot), and each folder with its view-only `shareLink`, its MCDFs (newest first) and its upload links |
| `create-mcdf-folder`, `update-mcdf-folder`, `delete-mcdf-folder` [`atelier-mcdf`] | `/mcdf-folders[/{id}]`: made (201) and renamed in OneDrive too, the name unique ignoring case (409) and without what OneDrive refuses (422); a new folder gets its view-only link when Microsoft allows one. Deleting deletes the OneDrive folder with everything in it and ends its uploads, answering `{ recycled }`: whether Microsoft sent it to the recycle bin rather than deleting it for good |
| `make-mcdf-folder-link` [`atelier-mcdf`] | `POST /mcdf-folders/{id}/share-link`: the folder's view-only link, opening every file in it to anyone holding it, `{ link }`; it replaces the one before, which stops working at once |
| `create-mcdf-link`, `update-mcdf-link`, `delete-mcdf-link` [`atelier-mcdf`] | `POST /mcdf-folders/{id}/links` `{ label }` (201, the link's address in `link`, kept sealed so it is given again; 500 without `APPSUITE_SEAL_KEY`), `PATCH /mcdf-links/{id}` `{ label?, uploadsOpen? }` (`false` pauses it and its uploads under way), and `DELETE /mcdf-links/{id}` (204): revoked, its uploads end and the link opens nothing; the MCDFs it brought stay, with its label in `via` |
| `download-mcdf-file`, `get-mcdf-screenshot`, `get-mcdf-thumbnail`, `delete-mcdf-file` [`atelier-mcdf`] | `/mcdf-files/{id}[/download, /screenshot or /thumbnail]`: the download is a 302 to Microsoft's address for the file, the screenshot is read from OneDrive (`private`, an hour), the thumbnail is the server's JPEG (`private`, a day, an ETag). Deleting deletes both files in OneDrive, the thumbnail and the record, answering `{ recycled }` |
| `get-public-mcdf-link` | `GET /mcdf-links/{id}/public`, for a session that opened the link (any other gets a 404): the folder's name, the link's label, `uploadsOpen`, `available` (OneDrive connected), the limits and `pieceBytes`. Never the folder's contents or the library's totals |
| `start-mcdf-upload` | `POST /mcdf-links/{id}/uploads` with `{ fileName, fileModified, bytes, turnstileToken }`, for a session that opened the link, Turnstile: 200 `{ id, received, bytes, pieceBytes }`. The same file chosen again (name, size and modified time) carries on from what OneDrive has. A `.mcdf` name (422), at most 2 GiB; a paused link or a full library is a 409; 429 after 30 starts from one address in 10 minutes |
| `send-mcdf-piece` | `PUT /mcdf-uploads/{id}?offset=` with the raw bytes (`application/octet-stream`) and a Content-Length: `pieceBytes` (30 MiB) from a multiple of it, or the rest of the file for the last (422 otherwise). The first must begin as an MCDF does (422, ending the upload). A piece OneDrive has already is answered as the upload stands; one past what it has is a 409, after which `start-mcdf-upload` says where to carry on. A paused link is a 409; an OneDrive without room is a 409 ending the upload; an upload ended, or that Microsoft let go, is a 404 |
| `finish-mcdf-upload` | `POST /mcdf-uploads/{id}/finish`, multipart `screenshot` (a PNG, JPEG or WebP of at most 32 MiB, judged from its bytes) and `comment` (up to 2,000 characters), once the MCDF has all arrived (409 before): 201 `{ name }`, the MCDF's name in OneDrive |
| `cancel-mcdf-upload` | `DELETE /mcdf-uploads/{id}`: ends it here and at Microsoft, freeing the room it held, 204 |

## Caching

An answer is `Cache-Control: private, no-store`, except a public read (the same for everyone), which is `no-cache` with an `ETag`; a request that already holds that ETag gets `304 Not Modified` with no body. The public reads are the two public tea-room ones, the open stamp rallies, the published festival maps and the Google Fonts list. The two font operations set their own `private` rules (the kit for five minutes, a font file for a week) and honor `Range` and `If-None-Match`.

### The public tea-room API

`GET /api/v1/tea-rooms/public` answers `{ teaRooms: [...] }` and `GET /api/v1/tea-rooms/public/{number}` the room itself (404 for an unknown number), for the Carrd pages that show live availability and pricing. Every field is camelCase, and no webhook is in it.

A browser may read it cross-origin only from an origin on the `teaRoomOrigins` setting (System -> Settings). `Vary: Origin` is always sent; for an allowed origin the answer echoes it in `Access-Control-Allow-Origin` (never `*`, never with credentials). A `https://*.example.com` entry covers every subdomain of `example.com`, not the apex. The preflight is answered for an allowed origin (`GET`, the `If-None-Match` header, `Access-Control-Max-Age` 600). Migration 74 seeds `https://senpan.cafe` and `https://*.senpan.cafe`; saved empty, the list allows no cross-origin read.

## Authentication (orientation)

Identity comes from either a **session cookie** (set by signing in, `POST /api/v1/auth/login`, `POST /api/v1/auth/passkey/finish` or Discord's callback; `GET /api/v1/me` says who it is) or a **personal access token** - `Authorization: Bearer pat_...`, never in a URL. A token inherits its account's permissions, so external clients (e.g. the FFXIV plugin) pass through the same guards as the SPA. What changes a way to sign in takes a session, and refuses a token with a 403: an account's own password, token and passkeys, and an admin's changes to or deletion of any account, or its Discord link. An operation that needs sign-in answers 401 when there is none, and 403 when the account lacks the access.

Signing in with Discord is three pages the browser opens rather than calls: `GET /api/v1/auth/discord/start`, `GET /api/v1/auth/discord/callback` (where Discord sends the browser back) and `GET /api/v1/auth/discord/invite/{token}` (an admin's one-time link to sign up, or to link a Discord account to an account, made with `POST /api/v1/discord-invites`). Each answers 302 whatever happens: signed in, to the admin area or the page `?next=` named; otherwise to `/admin/login?error=discord_*` with the reason. `GET /api/v1/config`'s `discordSignIn` says whether it is set up. An account made with Discord has no password until it sets one (`hasPassword` on the account).

Grantable page-permission keys: `bingo-game`, `bingo-cards`, `bingo-winners-log`, `bingo-patterns`, `bingo-presets`, `teahouse-announcements`, `teahouse-affiliates`, `teahouse-tea-rooms`, `teahouse-raffles`, `festival-map`, `festival-garapon`, `festival-stamp-rally`, `festival-ema`, `festival-gpose`, `festival-gil-lottery`, `atelier-fonts`, `atelier-carrd`, `atelier-forms`, `atelier-mcdf`, `system-settings`, `system-themes`, `system-images`, plus per-book-club `bookclub-yaoi` / `bookclub-yuri`. The Users page is admin-only (not grantable).

The owner accounts are named in the server's config (`-owners` / `APPSUITE_OWNERS`), and an account says whether it is one (`owner`). Nobody deactivates, demotes, renames or deletes an owner (403); only the owner itself sets its password (with `PUT /api/v1/me/password`) and makes or removes its Discord link. An admin doesn't deactivate, demote or delete its own account (403). The first admin is made on the host, never through the API: `app-suite admin -db <database> <username>`.

## Live events

Streams of server-sent events replace the WebSocket: the staff's, a board's, and the public pages' that follow a festival or a gil lottery. They are operations in the document (`stream-staff-events`, `stream-board-events`, `stream-festival-events`, `stream-gil-lottery-events`), each event a named schema, so the SPA's types for them are generated. All are `private, no-store` with no ETag, and the access log writes a stream once, when it closes.

| Stream | Who | Refused |
|---|---|---|
| `GET /api/v1/events` | A session or a Bearer token: the consoles and the plugin | 401 for nobody, 403 for an account with no permission, 503 when the feed can't take another stream |
| `GET /api/v1/board/{id}/events` | Anyone, by the board's card id | 404 for an unknown card, 403 for a pending personal card, 422 for a bad id, 503 with `Retry-After` past 500 open public streams |
| `GET /api/v1/festivals/{idOrSlug}/events` | Anyone, for a published festival: its dashboard and its ema board's page | 404 for a festival that isn't published, 503 with `Retry-After` past 500 open public streams |
| `GET /api/v1/gil-lotteries/{id}/events` | Anyone, for a lottery anyone may see: its page | 404 for one nobody may see, 422 for a bad id, 503 with `Retry-After` past 500 open public streams |

### The envelope

Every event is `{ id, type, gameId, at, payload }`: `id` is the event's number (also the SSE `id:`; 0, with none, for a `ping` or a `log`), `type` its name (also the SSE `event:`), `gameId` the game it belongs to or `null`, `at` an RFC 3339 time in UTC. The `payload` is the event's own. An event names what changed and the client reads it again over REST. Some carry their data instead: a draw carries the number called, an event with nothing to read again carries what it reports (a log line, a reaction, who answered half-time), and the public pages' events, which would otherwise send every visitor back to the server at once, carry what changed: `gil_lottery` the lottery as the public sees it, `ema_plaque` a plaque's new status, `ema_artist` whether the artist is away, `gpose_gposer` whether a booth's gposer is away.

### Events and who hears them

The hub filters every event by viewer. Admins hold every permission.

| Event | Payload | Heard by |
|---|---|---|
| `game_started`, `game_ended` | none: read the game again | boards, Game staff |
| `draw` | `{ drawn, winners }` | Game staff, at once |
| `draw` | `{ drawn }` | boards, after the draw delay |
| `yoever` | `{ playerName, count }` | boards, Game staff |
| `yoever_switched` | `{ enabled }` | boards, Game staff |
| `game_details` | `{ details }` | boards, Game staff |
| `halftime_prompt` | `{ autoPaused }` | Game staff |
| `halftime_resolved` | `{ minigame, by }` | Game staff |
| `auto_draw` | `{ enabled, interval }` | Game staff |
| `draw_delay` | `{ delay }` | Game or Settings staff |
| `minigame` | none | boards |
| `card_deleted` | none; that board's stream then ends | that board |
| `cards_changed` | none | holders of Cards |
| `patterns_changed` | none | holders of Patterns |
| `resource_changed` | `{ resource }` | holders of the page that shows the resource; `users` and `integrations` go to admins; `bookclub-<slug>` to that club's page. A write under `/raffles`, `/affiliates`, `/tea-rooms`, `/announcements`, `/announcement-types`, `/announcement-roles`, `/garapons`, `/stamp-rallies`, `/festival-maps`, `/ema-boards` and `/ema-requests` (both `ema-boards`), `/gpose-booths` and `/gpose-types` (both `gpose-booths`), `/gil-lotteries`, `/image-categories` (`images`), `/carrd-projects` (`carrd`), `/fonts` and `/font-files` (`fonts`), `/forms`, `/mcdf-folders`, `/mcdf-links` and `/mcdf-files` (`mcdf`, but not an upload started through a link) or `/book-clubs/{club}` sends it by itself (a cover upload sends nothing). Public writes send what they changed themselves: a raffle sign-up `raffles`, a garapon draw `garapons`, a stamp or a rally sign-up `stamp-rallies` (and `garapons` when a drawing link was issued), a stamp-card or dashboard read that wrote a card's completion `stamp-rallies`, a public ema submission or artist request `ema-boards`, a gpose sign-up `gpose-booths`, a gil lottery sign-up `gil-lotteries`, a form response `forms`, an MCDF arriving `mcdf` (as does OneDrive connecting, disconnecting or its daily check's outcome changing), and the announcement scheduler `announcements` after a sweep that wrote; the public raffle entry search and the gpose and gil lottery lookups send nothing. A garapon player made or deleted with its paired card, a rally delete, a map save or delete and a board delete also tell the pages they unlink; a font write also sends `settings_changed` |
| `settings_changed` | none | everyone |
| `theme_changed` | `{ styleId }`, `null` when the site went back to the default look | everyone |
| `tea_room_unlocked` | `{ id, name, roomNumber }` | Tea Rooms staff |
| `gil_lottery` | `{ id, lottery }`: the lottery as `get-public-gil-lottery` answers it, `null` once nobody may see it (deleted, or out of its window) | that lottery's page and its festival's dashboard (and the one it was filed under before a save moved it), whenever its pot, details, status or confirmed winner change; a pick before it is confirmed, and an unpaid sign-up, send nothing |
| `ema_plaque` | `{ id, status }`: a plaque's id and where it stands now, never whose it is | its festival's dashboard and the board's page, which follows its festival's stream, when staff approve or reject a site plaque and when the artist completes or reopens a request; sending one sends nothing here |
| `ema_artist` | `{ boardId, away }`: the board's artist went away or came back | its festival's dashboard and the board's page, when staff flip the board's away switch; a `PATCH` that changes nothing sends nothing |
| `gpose_gposer` | `{ boothId, away }`: the booth's gposer went away or came back | the dashboard of the festival the booth is filed under, whenever a `PATCH` sets `gposerAway` |
| `log` | `{ entry }` | admins only; lossy, never replayed |
| `resync`, `ping` | none | every stream |

A `halftime_resolved` is the first answer to the prompt; a second answer is refused with
409. A number inside its draw delay is hidden from anyone without the Game page, here and in `GET /game` and `GET /board/{id}`.

### Staying in step

- **Heartbeat.** Every stream gets a `ping` every 25 seconds, so a quiet stream isn't cut by a proxy. A client that hears nothing for much longer has lost the stream and opens it again.
- **Resuming.** The hub keeps the last 1000 events, with ids that keep rising across restarts. A client that reopens sends `Last-Event-ID` (a browser's `EventSource` does it by itself) and gets the events after it that it may hear. An id too old, or from before a restart, gets `resync`: read everything again.
- **Re-read on open.** The stream carries only what changes, so a client reads the state it shows again every time a stream opens, and on `resync`.
- **Slow clients.** A stream that falls 64 events behind is ended, and resumes from its last id when it reconnects.
- **Accounts.** A staff stream checks its account on every heartbeat and right after any account change. An account deactivated or deleted, a password change, signing out, or losing every permission ends the stream; losing one permission narrows what it hears. A client that gets 401 or 403 on reopening stops.

## Conventions

The standards' ([`api-and-realtime.md`](shared/standards/api-and-realtime.md)), in short:

- **Methods:** `GET` reads, `POST` creates (-> `201` with the resource) or runs a command, `PUT` replaces, `PATCH` changes only what it sends, `DELETE` removes (-> `204`).
- **Resources & items:** a collection is `/api/v1/<resource>`, an item `/api/v1/<resource>/{id}`; sub-collections nest. Path segments are kebab-case; JSON fields and query parameters are camelCase. A trailing slash answers as the path without it.
- **Commands:** a state change that isn't CRUD is `POST …/{id}/<verb>` (`…/close`, `…/pick-winner`); bulk writes are `POST` (`…/reorder`); deleting everything is `DELETE …/all`, answering `{ "deleted": N }`.
- **Times** are RFC 3339 in UTC, `null` for none.

The one intentional exception is signing in and out and signing up, under `/api/v1/auth/*` (`login`, `logout`, `register`, `passkey/begin`, `passkey/finish`), which stay small action-shaped credential calls rather than resource CRUD. A 401 from one of them means the credentials were wrong, not that a session ended.
