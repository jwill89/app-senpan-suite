# Changelog

All notable changes to the **Senpan App Suite** app are recorded here, in the format of [Keep a Changelog](https://keepachangelog.com/), and the app follows [Semantic Versioning](https://semver.org/).

The app is the Vue SPA and the Go API, built into one binary with one version. The plugin (SenpanCompanion, a Dalamud/FFXIV plugin) keeps its own version, as Dalamud needs, and its own changelog, [plugins/CHANGELOG.md](plugins/CHANGELOG.md).

Before 4.0.0 this version line was the SPA's own, released apart from the API, whose history is in [backend/CHANGELOG.md](backend/CHANGELOG.md).

## [Unreleased]

## [5.26.0] - 2026-12-26

### Added

- When a number is called, its square on a player's bingo board tints softly twice, as a hint to stamp it. The square is not stamped for them, and numbers called before they joined or while they were away don't pulse, but for the last one missed when a lost connection comes back. A player whose device asks for less motion sees the tint held still for a moment instead.
- "Disable Bingo Hints" on the Settings page turns that pulse off for everyone.

### Changed

- The Toji theme's text is a little lighter, so every pair of its colors meets WCAG AAA, where a button's hover fell just short. If its text or panel color was changed in the theme editor, it is left as it is.

### Removed

- The theme editor's two hover colors, "Primary accent (hover)" and "Secondary accent (hover)". Every button works out its own hover from the theme's other colors, so changing them did nothing. Saved themes lose the two values and look the same.

## [5.25.0] - 2026-12-26

### Changed

- Lists put in order by hand (Tea Rooms, Affiliates, Announcements, the patterns and the form builder) show their arrow buttons only while the "Arrow buttons" switch at the list's top right is on. It starts off, is one choice for every such list, and is kept in the browser. Shown, the arrows are buttons one over the other beside a row's handle, where Tea Rooms, Affiliates and Announcements had the bare words Up and Down at the row's far end and the form builder two arrows side by side among its other buttons. Rows are dragged by their handles as before.
- Every button that does something has an edge or a fill. The link button in a tea room's row had neither, and so did Copy in an MCDF file's links, Duplicate on a form's question, the festival map's zoom buttons, the plaque designer's undo, redo, layer and text buttons, the stamp picker, the end-of-game Tick All and Untick All, and the button that opens the navigation on a phone.
- Buttons that show only an icon are drawn wider and stand as close together as buttons with words, where a wide gap was left between them.

### Fixed

- A tea room's buttons stand beside its words, on two lines where the page is narrower, instead of on a line of their own that made every row taller. Its link, edit and delete buttons, and an announcement's edit and delete, go to the next line together, never one alone.
- Pointing at a part that folds lights its whole row, on Font Upload, the MCDF Library, the festival dashboard and the form builder's questions, where it lit only part of it or only its words.
- The plaque designer's font list stands right under its search box, where a tall blank space parted them.
- A pattern's handle stands on the line of its buttons, so its card is shorter.
- The form builder's Add Question button keeps its words on one line, beside a list no wider than it needs.

## [5.24.0] - 2026-12-25

### Added

- Raffles, lotteries, garapons, stamp rallies, gpose booths, plaque boards, festival maps and forms can be edited, duplicated, closed, reopened and deleted straight from the list, without opening them first, and have their link copied where they have a public page.
- A festival map is published and unpublished, a form opened and its link made, and a gposer or plaque artist marked away, from the list too.
- A garapon's drawing links and draw log, and a rally's cards and stamp log, open straight from the list too.
- The forms of all of these keep Save on screen however long they are, and say whether there are unsaved changes.
- Staff adding a drawing link or a stamp card pick the character's world, as raffles already ask.
- The theme editor's contrast check covers every button, field, message and list the site draws, and can check every saved theme at once.
- A stamp or prize can be placed on a rally's card by number as well as by dragging, so it can be done from the keyboard and lined up exactly.
- Announcements, tea rooms, affiliates and book club items show their Discord post as it will look while it is being written.
- Every list put in order by hand can be ordered from the keyboard and by Up and Down buttons, as well as by dragging.
- A pattern can be renamed and moved to another category from its Edit button.
- A picture opened large, such as a plaque waiting for review, can be zoomed and moved about, by touch too.

### Changed

- The Raffles, Gil Lottery, Garapon, Stamp Rally, Gpose Booth, Ema Plaques, Festival Map and Forms pages are laid out alike: current and closed ones in matching tables with one search over both, a status that says Open, Scheduled or Dates passed in words, and the buttons in the same order everywhere.
- Their forms put the same things in the same places: Basics, Dates, Festival, how it works, then signing up or redeeming. Dates sit beside the festival, and the picture beside the title and description, so the forms are shorter.
- The forms of Tea Rooms, Affiliates, Announcements, Game Presets and Book Club items are laid out the same way, with Save always on screen. A reading list's items, and each Discord webhook, are edited on a screen of their own.
- Statuses in the admin's tables and lists are plain colored words with no box around them, so they no longer look like something to press.
- An announcement's time zone is found by typing part of its name.
- A row's buttons in the Tea Rooms, Affiliates, Announcements and Book Club lists go under its words where they would squeeze them.
- Saving an item with something missing says what, beside the field, in place of a Save button that is grayed out.
- On and off options in every admin form are now full rows with a line on what they do and a clear On or Off, in place of small checkboxes that were easy to miss.
- Dates in the admin's lists no longer show seconds, and say From or Until when there is only one.
- Closing or deleting an item asks about it by name. Closing a garapon or a stamp rally now asks first.
- A rally's stalls are paused from a button in the list's Stalls column, with a switch for each, in place of a panel that folded out of its card.
- A plaque board's page and a gpose booth's list everyone in tables that sort and filter, and draw as cards on a phone.
- A form's questions, responses and settings are tabs, and a response opens from its date.
- Every button, field, table, window and message across the site is drawn from one shared set, in each theme's own colors, so they look and work alike on every page.
- Each page's title is a bar across the top, and an item's page no longer repeats its system's icon.
- The admin's pages are listed as links, so one opens in a new tab, and on a phone the list opens from the Menu button.
- The text editor reads and writes formatting as Discord does where the text is posted there, and as the site draws it everywhere else.
- Tables have one search, a count, pages and a choice of rows in the same places everywhere, and can be sorted from the keyboard.
- The home page and the cards that lead to another page are links, so they open in a new tab.
- Statuses on the public pages are plain colored words too.
- A player's board settings have their labels back beside each control, and a pattern's whole name shows under it.
- The New Pattern and Category forms are laid out like every other form.

### Fixed

- A half-filled book club item is no longer cleared when another admin changes the list.
- An announcement's button, an affiliate's opening hours or a book's source that is missing its link or time is pointed out when saving, in place of being left out without a word.
- On a phone, the button that removes an affiliate's opening hours is on the screen, and the Users page no longer slides sideways.
- A theme's name shows in full in the theme list, where it was cut short beside its statuses.
- The space bar draws the next number only when nothing else has the focus, so choosing from a list with it no longer calls one.
- A win pattern, a stamp's picture and a sortable table heading can all be reached from the keyboard.
- Deleting a Carrd folder can be done from the keyboard, and its button says which folder it deletes.
- The human check on sign-in and sign-up says so when it can't load, in place of an empty space.
- A gil lottery's description is open when its page opens.
- On a phone, the form builder's question names no longer run down the page a letter at a time, and its buttons stay on the screen.
- On a festival's page, a lottery's pot no longer runs out of its tile, and the tiles' names stay on one line.

## [5.23.0] - 2026-12-24

### Added

- Admins have a History page under System. It says who changed an account, a permission or a setting, when, and what it was before and after. Passwords, keys and webhooks show only that they changed.
- The Access Token window says when your token stops working.

### Changed

- Everyone is signed out once by this update and signs in again. Access tokens carry on.

### Security

- When an admin sets a new password for someone, their passkeys, Discord link and any unused Discord link made for them go too, so only the new password gets into the account.
- An access token that goes unused for 90 days stops working. Using it, as the plugin does, keeps it going.
- The sign-in cookie can no longer be set or replaced by another site under the same domain.
- Someone at a browser left signed in can no longer guess the account's password without end. After five wrong ones, changing the password or adding a passkey waits up to 15 minutes.
- An SVG keeps only the parts that draw. Before, the parts known to be harmful were taken out and anything else stayed.
- The web server's log no longer holds the private links of garapon players, stamp cards, gpose photos, fonts and Discord invitations.

## [5.22.2] - 2026-12-22

### Fixed

- A screenshot sent with an MCDF that is an animated or broken WebP is refused with the reason, in place of a server error.
- A Carrd folder or path longer than the disk takes is refused as one that isn't valid, in place of a server error.
- Saving a festival map or a stamp rally that names an affiliate deleted in the meantime says so, in place of a server error.

### Security

- A small font file made to unpack or unfold into a vast one can no longer use up the server's memory and stop the site, or keep it from starting again. Such a font keeps the format it was uploaded in.
- A GIF can no longer hide frames from the limit on how many it may have.

## [5.22.1] - 2026-12-20

### Security

- The service's logs are closed to the server's other accounts.
- Each deploy ends by checking that the service's program still belongs to root and its data, settings and logs are closed to the server's other accounts, and says what to fix if either has drifted.

## [5.22.0] - 2026-12-19

### Changed

- The server keeps three days of its database's daily backup in place of 28, and no archive of the uploads: both have a copy elsewhere now.

### Security

- Discord webhooks, the Google Fonts key, the key font links are made with and players' garapon links are encrypted in the database, so a copy of it gives none of them away. The server encrypts what it already holds at its first start on this version, which needs `APPSUITE_SEAL_KEY` set if it holds any.
- Passwords are hashed with more work, so a stolen hash takes longer to guess. Each account's is renewed the next time it signs in with its password.
- Copying a garapon link this server can no longer read says so, in place of copying a broken one.

## [5.21.0] - 2026-12-19

### Added

- A `-plugin` flag names the folder the plugin is served from. Without it, that is still the data folder's `plugin`.

### Security

- The service can no longer replace its own program, or the plugin that Dalamud downloads from it: both belong to root, outside the folder the service writes in.

## [5.20.0] - 2026-12-18

### Security

- The database, the uploads and the logs are closed to the server's other accounts: the service makes its files and folders readable by its own account alone, and a deploy stops if the data folder is open to others.
- A burst of sign-ins or heavy pictures can no longer use up the server's memory and stop the site.
- A picture that would take too much memory to open is refused even when it is under 40 megapixels: a very large 16-bit PNG or progressive JPEG. Saving it as an ordinary PNG or JPEG gets it through.
- The staff note on a bingo card, and whether the card is protected, no longer reach players in the data behind their board.
- An admin's access token can no longer change or delete accounts, so a leaked one can't reset a password or make an admin. That now takes signing in on the site.
- Signing in with a passkey, or adding one, always asks for the device's PIN, fingerprint or face. A security key with no PIN needs one set first.

### Fixed

- Themes: saving a new theme no longer closes the editor with an error, and a saved theme stays open, ready to set active. Another admin saving a theme no longer closes yours and loses your unsaved changes; the editor closes only if its theme is deleted.
- Image picker: screen readers hear each picture by its file name and which one is chosen.
- The changelog tells screen readers which version is shown, and the theme editor's preview and WCAG check keep their headings in order.
- The sidebar's versions say "server version unknown" in words when the server's version can't be read, instead of only turning amber.

## [5.19.1] - 2026-12-13

### Security

- The server is built with Go 1.27.5, which fixes ways a request could make it spend too much memory or time.

## [5.19.0] - 2026-12-08

Needs a one-time step after the deploy, by an owner (docs/ops.md, Upgrading to 5.19.0).

### Added

- MCDF Library, a new page in the Atelier Yao section: staff make a folder for a character or a project, and the MCDFs people send through its upload links go into that folder in the owner's OneDrive, each with its screenshot. The page lists each folder's MCDFs with a thumbnail of the screenshot, the comment, when it arrived and through which link, and offers Download and Delete, with a search across folders, MCDFs, links and comments.
- MCDF Library: an owner connects OneDrive on the page, and the page says whether the library can be reached and why not, how much room OneDrive has, and how much of the library's 20 GB is in use. A daily check keeps the folders and files in step with OneDrive, putting back a name changed there by hand and making a folder deleted there again.
- MCDF Library: each folder has a view-only link to its folder in OneDrive, which staff copy or replace, and as many upload links as it needs, each with a label saying who it is for. An upload link can be copied again at any time, paused, or revoked, and revoking it keeps the MCDFs it brought.
- MCDF Library: an upload link opens a page where its holder sends an MCDF of up to 2 GB, a screenshot and a comment, with the upload's progress shown. A dropped connection is tried again from where it stopped, and choosing the same file again within a day carries on from there.

### Fixed

- The App and Plugin version buttons at the foot of the admin sidebar were smaller than a pointer or finger can reliably hit; they are now at least 24 pixels high.

### Security

- An upload link is left out of the server's logs, Apache's included, since anyone holding it can send files into the library.

## [5.18.0] - 2026-12-08

### Added

- Forms, a new page in the Atelier Yao section: staff build a form of sections and questions (short and long text, single and multiple choice, dropdowns, yes or no, numbers, scales, dates, a character's name and world, and blocks of text). Sections and questions drag into order, any of them can show only when an earlier answer says so, and Preview shows the form as a visitor sees it.
- Forms: a form is shared by its link alone. Staff can copy the link again at any time, or make a new one, which stops the old one opening the form. A link that is mistyped or replaced opens a page that says so.
- Forms: a form opens and closes by hand, and can also take responses only between two dates or up to a number of responses. Visitors see every section on one page, and each answer is checked before the form is sent.
- Forms: the responses are a table on the form's page, each opening in full, and export as CSV or Excel. Editing a form that already has responses keeps each response as it was answered, and a removed question's answers stay in a column of their own.

### Changed

- The deploy adds a key to the server's settings, the first time it runs on a host without one, which each form's link is kept sealed under (docs/ops.md, Upgrading to 5.18.0).

### Security

- A form's link is left out of the server's logs, Apache's included, since anyone holding it can open the form.

## [5.17.0] - 2026-12-07

### Added

- Ema Plaques: each board has its own page, as raffles and gil lotteries do, listed at Ema Plaques and on the home page while a board is open. Visitors design a plaque or ask the artist there, under the same name and world as on the festival dashboard.
- Every admin page whose items have a public page (Raffles, Gil Lottery, Gpose Booth, Stamp Rally, Ema Plaques, Festival Map) has a Copy Link button: on an item's page it copies the link to that item's public page, even while the item isn't open yet, and on the list it copies the link to the public list.
- Gpose Booths: a booth names its gposer (Yao Shi unless set), shown on its sign-up panel, and a switch on the booth's page marks the gposer away. While it is on, the sign-up panel says gposes are on hold until the gposer is back, and open pages update as soon as it is flipped.
- Gpose Booths: a booth's Your Turn Details are shown to a visitor on the festival dashboard and the booth's page when their turn comes, at the same time as the alert, until their sign-up is finished.
- Gpose Booths: a booth can have a Discord webhook. Each gpose uploaded for a sign-up is then posted to that channel too, and the Finished list shows which were posted, with a Post button to send one again if posting it failed.

### Changed

- Admin sign-ins now last a week from the last time they're used, instead of ending 24 hours after signing in.
- Gpose Booths: marking someone at a basic booth a no-show or canceled now asks whether to open their place back up. Keeping it leaves the place used, and it can be freed later from the Finished list.
- Ema Plaques (admin): Copy Dashboard Link is now Copy Link, which links to the board's own page. On a festival map's page, Copy public link is now Copy map link, beside a Copy Link to the festival's dashboard.
- Forms leave more room between fields, and between a field's help text and the next field, so each reads as its own. The sign-up forms on the festival pages (gpose booths, gil lotteries, a raffle's entry, the stamp rally, who's visiting) label the Character Name box as they label World.
- Ema Plaques (admin): each day on a board's form is a box of its own, with every field labeled and a Remove Day button.
- The festival forms are split into titled groups, a line between each: the Gpose Booth, Ema Plaques, Gil Lottery, Raffle, Stamp Rally, Festival Map and Garapon forms on the admin pages, and the sign-up forms on the festival pages. A screen reader names each group by its title.

### Fixed

- Date and time boxes no longer cut off the time, on a festival map's dates and stall hours, an ema board's days, or a form narrow enough to squeeze one.
- Numbered and bulleted lists in Markdown text, such as an ema board's do-it-yourself instructions, keep their numbers inside the text, and paragraphs keep a little space between them.

## [5.16.0] - 2026-12-05

### Added

- Ema Plaques: a board can be pinned to a stall on its festival's map, as a raffle can. The stall's panel on the map then shows the board while it is open, with a link to hang a plaque, which on the festival dashboard jumps to the plaques.

## [5.15.0] - 2026-12-05

### Added

- Ema Plaques (admin): a board can be duplicated, from its page or from the closed boards table, to start next festival's board with its days, webhooks and wording already in place.
- Ema Plaques: a switch on a board's page marks the artist away. While it is on, visitors can't send the artist a request, and the festival dashboard says the artist has stepped away and will be back later. Open dashboards update as soon as it is flipped.
- Stamp Rally (admin): a Placeholder Size setting sets how large every not-stamped overlay is drawn, and the card preview can show the card empty as well as stamped.
- Gil Lotteries: a lottery can have a Lottery Image, shown as a raffle's prize image is: on its cards, at the top of its page and of its admin page, and beside its title on the festival dashboard.
- Gpose Booths: a booth's card, on the admin page and on the public list of booths, shows its first example gpose.

### Changed

- Ema Plaques (admin): the page now looks like the Raffles page: open boards as cards, closed boards in a searchable table, and Edit, Duplicate, Close and Delete on a board's page.
- Stamp Rally: every not-stamped overlay on a card is drawn the same size, centered on its slot, however large or rotated the slot is. By default it fits the smallest stamp or prize slot, so it no longer spills out of the prize slots.

## [5.14.1] - 2026-12-03

### Fixed

- Festival dashboard: a festival with more than one open stamp rally shows the one running now, as the Stamp Rally page does, so visitors can sign up for it. It showed the newest one even when that one's dates hadn't started or had already passed. The festival map badges the running rally's stalls again in that case.
- Festival map: a stall with more than one raffle links the one running now. A newer raffle that hadn't opened yet, or had closed, left the stall with no raffle link.
- Both prefer a rally or raffle whose dates are set and include today over a newer one with no dates.

## [5.14.0] - 2026-12-02

### Changed

- Adopted the shared American English standard: the app's text now reads color, canceled, center (the upload canceled message, the Discord sign-in canceled message, the free center cell's hint and the theme editor's color descriptions).
- Stamp Rally: a stamp's password works in upper or lower case, however staff wrote it.

### Fixed

- Stamp Rally (admin): a rally with a prize saves again. Every save with one failed with "validation failed".

## [5.13.0] - 2026-11-29

### Added

- Stamp Rally: a prize can be marked Requires all stamps. On a rally that asks for a number of food and game stamps, a card that meets the count shows its other prizes, and this one stays hidden until every stamp on the card is collected. The participant's card says how to reveal it.

## [5.12.0] - 2026-11-29

### Added

- Gpose Booth: a booth has an Available From and Available To, as raffles and gil lotteries do. Visitors don't see a booth before it opens; once it ends, it takes no more sign-ups, but the people already in line still see their place and their gpose until staff close it. The admin list marks a booth as Scheduled or Window passed.

### Changed

- Gpose Booth (admin): example gposes are picked from the image library, with the same picker as every other picture on the site, and a copied booth keeps them. Uploading a new picture now needs the Images page, as it does elsewhere. Examples uploaded before are in a new Gpose Examples image category.
- Festival dashboard: the sections now run Map, Stamp Rally, Garapon, Gil Lottery, Raffles, Gpose Booth, Ema Plaques.
- The home page's Festival Map card takes you straight to the festival when only one is published, instead of a list with one choice.

## [5.11.0] - 2026-11-29

### Added

- Ema Plaques: the festival dashboard updates as soon as staff approve or reject your plaque, or the artist finishes your request, and a message says what happened.

### Changed

- The home page lists the Festival Map above the Raffles.
- Ema Plaques: a plaque staff didn't approve no longer shows as "Not approved", which read like it was still waiting. A yellow bar says "Your plaque was not approved by staff. Please design another one." instead, while that day is still taking plaques.

## [5.10.0] - 2026-11-29

### Added

- Gil Lottery (Festival): run a lottery for a pot of gil. Each one has a title, a running period, the seed gil the venue starts the pot with, and how the pot splits between the winner and the house (the two shares make 100%).
- Two entry types: **Ticket Entry** sells tickets at a set price, one chance each, with an optional cap per person; **Single Entry** takes one entry each of any amount between a minimum and a maximum, every entry one equal chance.
- Visitors enter on the lottery's own page, the festival dashboard or the home page's new card while it runs; staff add entries from the Gil Lottery page at any time until it closes. Only what is paid reaches the pot and the draw, so staff record each payment, in full or in part.
- The pot updates live on the lottery's page and on its festival's dashboard, and a stall running one links to it from the festival map.
- Staff pick a winner, pick another if they aren't there to claim it, and confirm them; the winner is only shown publicly once confirmed, and confirming closes the lottery.
- Ema Plaques: the plaque designer has a Brush. Paint in any size and color, transparency included. The paint goes on a layer of its own, which you can move, hide, reorder and erase like a picture.
- Ema Plaques (admin): click a plaque waiting for review to open it as large as the window allows, and click it again to see its actual pixels, so details the tile shrinks can be checked before approving. Approve and Reject are beside it.

### Changed

- Every world drop-down lists only the North American and European data centers. Japanese and Oceanian characters can't travel to the venue's data center, so their worlds are no longer offered. An entry already saved with one of those worlds keeps it.
- Gpose Booth (admin): the page now works like the Raffles page. Open booths show as cards that open their sign-ups, and closed booths are listed in a table you can search, with View, Copy and Delete.
- Gpose Booth (admin): a booth can be duplicated, from its own screen or the closed table, to start a new one with the same types, prices and limits. The copy leaves out its open times, its festival and its example gposes.

### Fixed

- The color picker's typed values (HEX, RGBA) were dark gray on a dark background, in the stamp color picker and the theme editor; they now read in the theme's text color.
- A confirmation opened from inside another dialog, such as closing the plaque designer with unsaved work, showed behind that dialog, and Escape closed the dialog beneath it. The confirmation now shows on top, and Escape closes it first.
- Gpose Booth: on a booth's own page, the booth's headings now follow the page title without skipping a level, so screen readers get a correct outline.

## [5.9.0] - 2026-11-29

### Added

- Festival Map: a stall can hide its affiliate's name. With **Hide Affiliate Name** on, the public map labels the stall by its title (a Front Desk, say) and its panel shows no affiliate logo or links, so a stall that needs it must have a title.
- Gpose Booth: staff can add up to 12 example gposes to a booth (PNG, JPEG or WebP, up to 32 MB each) from its form. People see them on the booth's page and the festival dashboard when they sign up, and can open each one full size.

## [5.8.1] - 2026-11-28

### Fixed

- A festival map embedded on another site no longer says the site "refused to connect" to a visitor who had been to this site, or seen the embed, before: the app's offline copy answered for the embed with the policy that refuses every frame, and now leaves it to the server. A browser still holding the old copy may show the error once more while it updates.

## [5.8.0] - 2026-11-28

### Added

- Gpose Booth: once a sign-up is marked completed, staff can upload its gpose (a PNG, JPEG or WebP of up to 32 MB) from the booth's sign-ups, and replace or delete it.
- The visitor sees their gpose under that sign-up on their festival dashboard and the booth's page, and can view or download it. It is kept for 24 hours from the upload, then deleted; the dashboard keeps showing a booth that has closed while a gpose there lasts.

## [5.7.1] - 2026-11-27

### Fixed

- Sign in with Discord is back: the server reads its settings as `APPSUITE_DISCORD_APPLICATION_ID` and `APPSUITE_DISCORD_CLIENT_SECRET`, with the same `APPSUITE_` prefix as every other setting in the env file, and no longer reads the names without it.

## [5.7.0] - 2026-11-27

### Added

- Gpose Booth, a new page under Festival: set up a booth with Basic Signup (people sign up in order up to a limit, then an optional waitlist) or Timeslot Signup (people book a start time inside the booth's open hours, with an optional waitlist), choosing which gpose types it offers and each one's gil price and, for a timeslot booth, its length.
- Gpose types (Solo, Couple, Group and any others) are one list for the whole site, managed from the Gpose Booth page.
- Staff see each booth's sign-ups in order (by time at a timeslot booth) and mark each one completed, a no-show or canceled, record it paid, and undo a mistake. At a basic booth a freed place goes to the next person on the waitlist; at a timeslot booth staff put someone from the waitlist into a slot a no-show freed.
- Staff can call the next person up at a basic booth: their festival dashboard and booth page chime, vibrate on a phone and flash the tab until they dismiss it ("You're next in line for the gpose booth! Please be ready in 10-15 minutes!").
- A timeslot booking at a festival's booth alerts the visitor on the festival dashboard the same way from 10 minutes before their slot.
- Each open booth has its own sign-up page, listed from the home page, and a booth filed under a festival shows on its dashboard and, when pinned to a stall, in that stall's panel on the map.

## [5.6.0] - 2026-11-25

### Changed

- The festival dashboard gives each section the page's full width, one under another, and each folds away from its heading while still showing its tally. The stamp card and the garapon drum sit beside their stall and prize lists, and the raffles sit side by side.
- The festival dashboard's header puts the days first, then a folded description set as readable text, then who is visiting.
- The festival map fills its section on the dashboard.

### Fixed

- A stall's name on a festival map no longer breaks in the middle of a word or loses lines off its edge: a name that doesn't fit its stall is drawn smaller until it does, on the public map and in the admin editor.
- The stamp-rally mark on a festival map stall no longer covers the end of the stall's name.
- A festival map stall's details no longer repeat its name, as in "Atelier Yao - Atelier Yao", when the stall is titled after its affiliate, has no affiliate, or its title starts with the affiliate's name.
- In the admin map editor, a stall with no affiliate shows its title, as the public map does, instead of no name.

## [5.5.0] - 2026-11-16

Needs one-time steps at deploy (docs/ops.md, Upgrading to 5.5.0).

### Changed

- The admin pages' text editor (announcements, raffles, book clubs, the festival's pages, presets, tea rooms and the rest) is a new one, with the same top toolbar, emoji button and formatting, and a row for a link's address. It saves line breaks, Discord timestamps, mentions and emoji as typed. Saving a field written with the old editor may tidy its Markdown: `*` bullets become `-`, `__bold__` becomes `**bold**`, and trailing-space line breaks become plain newlines; opening a form without typing changes nothing.
- Every font is served by the site itself: the body font, and any Google font picked as the header font or in the ema plaque designer, which the site fetches once and keeps, so visitors' browsers no longer contact Google.
- The admin's changelog shows the app's whole history, its releases before 4.0.0 included, and the plugin's in its own view.
- The header-font picker on the Settings page reads the list of Google Fonts through the site, so the Google Fonts key never reaches the browser.
- The Carrd Upload page shows its previews from this site rather than from carrd.senpan.cafe; copied links still give the public address.
- The deploy needs an `AppPort` setting and no longer assumes a port.
- The deploy archives the uploads (images, fonts, Carrd files and sounds) daily on the host, keeping seven days, and copies them to the dev machine with the database; the service is capped at 384 MB of memory.
- The server writes a log file only when `-log-file` names one; the service's unit names the same file as before.
- A new database starts with no account: the first admin is made on the host with `app-suite admin`, which is also the way back in when nobody can sign in. The name `admin` is no longer reserved or protected.

### Added

- System -> Settings lists the sites that may show a festival map in a frame. It starts with the sites allowed to read the tea rooms.
- Owner accounts, named in the server's settings (`APPSUITE_OWNERS`): nobody deactivates, demotes, renames or deletes an owner, or sets its password from the Users page, and the Users page marks them.
- An admin can't deactivate, demote or delete its own account, so the last admin can't lock everyone out.

### Fixed

- A festival map's embed shows again on the sites that list allows; every page had refused to appear in another site's frame.
- Screen readers name each admin form field by its label, name every table's actions column, and no longer meet drag handles they couldn't use on the festival map and placement editors.
- Markdown tables keep their column alignment.

### Security

- Every page is served with a strict Content-Security-Policy: a fresh nonce on each page, no inline styles or scripts, and only the hosts the site uses. A setting turns it to report-only without a deploy.
- The site sends `Referrer-Policy: same-origin` on every answer, and HSTS from the web server for all three names.
- Visitors' addresses are restored by the web server from Cloudflare, so the rate limits and the log count each visitor, and an IPv6 visitor's whole /64 counts as one.
- An uploaded SVG's inline styles are kept as presentation attributes, so flourishes look the same under the policy.
- An account named `admin` still using the password `admin` has its password cleared on upgrade; a linked Discord account or passkey still signs it in, and the host command sets a new password.

## [5.4.0] - 2026-11-13

Needs a one-time step in the Discord Developer Portal (docs/ops.md, Upgrading to 5.4.0).

### Added

- Sign in with Discord, from the sign-in page, for an account linked to a Discord account. Nobody signs up by signing in with Discord.
- On the Users page, an admin makes a one-time Discord sign-up link: whoever opens it gets an active account named after their Discord username, with no pages until an admin grants them. The link works for a week.
- On the Users page, an admin makes a one-time link that links a Discord account to an existing account and signs its owner in, or unlinks one. The link works for a day; only the admin account links its own.
- The Users page shows the Discord account each account signs in with, and an admin can rename an account.
- An account made with Discord sets its first password, or adds a passkey, without being asked for a current password. Unlinking Discord or removing a passkey is refused when it would leave the account no way to sign in.

## [5.3.0] - 2026-11-11

Needs a one-time step at deploy (docs/ops.md, Upgrading to 5.3.0).

### Changed

- The deploy installs the service's systemd unit and the Apache vhost from templates in the repo, so the host runs what the repo says, and disables any other enabled Apache site serving the vhost's names. The unit is no longer edited on the host.
- The service reads its secrets, the Turnstile secret and the session secret, from a root-only env file instead of `Environment=` lines in its unit. The deploy stops before building anything if that file is missing or readable by others, or if the unit still passes `-webroot`.
- The deploy needs a `ServiceUser` setting (the account the service runs as) and takes an optional `AppPort`, `EnvFile` and `HostKey`; `RemoteDbPath` is gone.
- The app listens on the loopback address only.

### Security

- The server is built with Go 1.27.4, which fixes a way it could crash while reading a request.

## [5.2.0] - 2026-11-10

Needs a one-time step at deploy (docs/ops.md, Upgrading to 5.2.0).

### Changed

- The app serves its own pictures (`/images/`), Carrd sites (`/carrd/`) and plugin repository (`/plugin/`) from a data folder beside its database; every address stays the same, `fonts.senpan.cafe/kit.css` and its font links included.
- Pictures and Carrd files are cached for a day, so a replaced picture can show the old one until then unless it is purged at Cloudflare.
- Fonts are reachable only through `kit.css` and its tokenized links, gated by each font's allowed sites, never as plain files.
- The `-webroot` flag is now `-data`. A unit still passing `-webroot` won't start.
- The deploy installs the Apache vhost itself and needs a `CertName` setting (the certificate the vhost uses) in place of a web root setting.

### Fixed

- The game sounds play again. Since 4.0.0 a release carried none of the four sound effects, so the "game" sound mode and the Yoever reaction were silent; the app now serves `/sounds/*.mp3` from the data folder's `sounds/`.

## [5.1.0] - 2026-11-10

### Changed

- Ema Requests is no longer a menu link: a plaque board's artist requests are a table on its own page, with Post Plaque, Complete and Reopen on each row. The Ema Plaques link counts plaques awaiting review and requests awaiting the artist together.
- `festival-ema` is now the one permission for all of Ema Plaques. An account that held `festival-ema-requests` holds it in its place, and so sees the boards' setup, webhooks included.
- `GET /api/v1/ema-requests` is gone; a board's requests are among its plaques (`GET /api/v1/ema-boards/{id}/plaques`, `kind` `artist`).

## [5.0.1] - 2026-11-10

### Changed

- No user-visible changes.

## [5.0.0] - 2026-11-10

### Changed

- The whole API moves under `/api/v1` with camelCase fields everywhere, described by an OpenAPI document. It needs plugin 4.0.0.0; an older plugin can't reach this server.
- Every error is problem details (`application/problem+json`) with a readable message and, for a failed validation, each field named. A rate-limited request says when to try again, and a failed Discord post answers 429, 503 or 500 instead of 502.
- The live feed is server-sent events (`GET /api/v1/events` for staff, `GET /api/v1/board/{id}/events` for a board) in place of the WebSocket. Staff hear only what their pages cover, and a number still inside its draw delay is hidden from anyone without the Game page.
- Signing in and out and signing up are under `/api/v1/auth/`. A personal access token can't make or revoke tokens, change the password or touch passkeys, and adding a passkey asks for the account's password.
- Saving settings is refused with a 409 when the copy saved from is older than what is stored, so a page left open can't undo a later save. The Google Fonts key is an admin-only integration, and the Discord webhooks of affiliates, tea rooms and each book club are set on their own pages.
- The public tea-room API at `/api/v1/tea-rooms/public` answers with camelCase fields (`{ "teaRooms": [...] }`) and, cross-origin, only to the sites on the new "Allowed sites for the public tea-room API" setting (System -> Settings). The Carrd pages' scripts need the new fields and address.
- Image uploads are checked on their bytes: JPEG and PNG are re-encoded, which drops metadata such as EXIF and GPS; GIF and WebP are kept as sent; an image over 40 megapixels or 16384 pixels a side is refused.
- A raffle sign-up is refused when the raffle is closed, outside its window, details-only or out of allowance, and an allowance over 100 is refused. Picking another winner or confirming one names the winner it means, so two consoles can't pick over each other.
- Other actions refuse with a reason: drawing from a closed or empty garapon, stamping a stamp already collected or at a closed or paused stall, publishing a map with no base image, deleting an announcement type or role still in use, and publishing an empty reading list.

### Removed

- The WebSocket (`/api/ws`), the hand-written API spec at `/api/docs` and the old `/api/fonts/pub/` font address; `fonts.senpan.cafe`'s own addresses are unchanged.

### Fixed

- Half-time reaches every console: answering it closes the prompt on all of them and in the plugin, and a console that opens mid-game gets the pending prompt.
- Ending a game from an out-of-date view no longer ends a newer game with the old one's winners, and starting a game while one is live is refused unless the request says `replace`.
- Admin pages stay in step when another admin changes patterns, categories, presets, the winners log, a map, the draw delay or an announcement, and a stamp card's completion reaches the Stamp Rally page. The card preview saves only the fields its editor changed.
- Renaming an image category no longer moves its folder, which broke every stored picture path under it.
- A right stamp password no longer clears the wrong guesses before it; ten wrong passwords in ten minutes from one address hold back even a right one.

## [4.1.0] - 2026-11-09

### Changed

- Sign-ins are kept in the database, so a deploy or restart no longer signs everyone out.
- Every time the API sends is RFC 3339 in UTC to the second (`2026-11-09T21:30:00Z`), and a raffle or stamp-rally time that isn't in that form is refused with a 400.
- A database that 4.0.0 has not yet brought up to date is refused at start.

### Fixed

- The admin's access-token and passkey dialogs show their times correctly.

## [4.0.0] - 2026-11-09

### Changed

- The frontend (3.32.0) and the backend (3.28.0) give way to one app version, 4.0.0, for the site and the API together. The plugin keeps its own version.
- The Go binary serves the site itself, with the same cache rules and security headers Apache set; Apache serves only the web root's own folders (`images/`, `carrd/`, `plugin/`) and proxies the rest to the app.
- `GET /healthz` answers with the version running and the schema's (503 when the database doesn't answer), for the deploy and an uptime check.
- The admin footer shows the app's version and the plugin's, and says when the server runs a different version from the open tab.
- The deploy ships the newest release, skips one the host already runs (`-Force` deploys it again), and takes `-Target app` or `-Target plugin`; `task deploy:frontend` and `-SkipBuild` are gone.

## [3.32.0] - 2026-11-07

### Changed

- Adopted the shared lint rules and test settings.

### Fixed

- Every page now has a main landmark and a level-one heading for screen readers; the visible page titles are unchanged.
- The footer's links stand out from its text by weight as well as color, and the Admin Portal button on the home page is easier to read.
- The player's volume control and the stamp lookup's world picker are now labeled for screen readers.

## [3.31.1] - 2026-11-01

### Changed

- Building the app now needs Node 26.

## [3.31.0] - 2026-10-31

### Added

- Each day on a plaque board has an Artist Requests limit beside its webhook (empty for no limit), with the number of requests so far shown next to it.
- On a limited day, the festival dashboard's Ask the Artist option shows how many requests are left and is disabled once the day is full; designing on the site is unaffected.
- Post Plaque in Ema Requests: the artist uploads the finished plaque (PNG, JPEG, GIF or WebP, up to 10 MB), looks it over and posts it to that day's Discord channel, which marks the request complete.

### Fixed

- Sending a plaque from an out-of-date page now refreshes the dashboard and shows why it can't be sent.

## [3.30.0] - 2026-10-30

### Added

- A festival with a plaque board gets an Ema section on its dashboard, offering one plaque per person per festival day and showing their plaques and where each stands.
- Design it yourself: save the blank plaque, decorate it in any image editor and post it in the festival's Discord, following the board's instructions.
- Design it here: an image editor on the page for placing pictures and text, with the finished plaque downloaded or sent for staff review before the app posts it to Discord under the visitor's name.
- Ask the artist: describe the plaque and the board's artist makes it.
- Festival -> Ema Plaques lets staff set up one board per festival (template, instructions, options offered, and each day's Discord webhook) and review submitted plaques; approving posts one, rejecting lets its author send another.
- Festival -> Ema Requests is the artist's own queue of what visitors asked for, marked complete once posted, under its own permission.

## [3.29.0] - 2026-10-29

### Added

- A festival dashboard at `/festival/<shortcode>` puts the stall map, stamp rally, garapon and raffles of a festival on one page, so a visitor can take part in all of them and see their stamps collected, draws left and raffles entered at the top.
- On the dashboard, the map marks stalls you have already stamped with a ring and a check, and a stall you still need offers a stamp-password box in its panel.
- A stamp card or garapon link for a rally in a published festival offers "Open the festival dashboard", which brings the link along.
- The dashboard remembers who you are on this device only, and "Forget this device" clears it.

## [3.28.0] - 2026-10-17

### Added

- A tea room whose unlock time arrives raises a pop-up on every open admin page for accounts that can manage tea rooms, naming the room, with a chime, a vibration on phones that support it and an Open Tea Rooms button; the site has to be open to hear it.
- Alerts stay until dismissed and stack in the top-right column instead of replacing each other, and a "Saved" toast no longer wipes one.

## [3.27.0] - 2026-09-19

### Added

- A Hide Custom Cards toggle in System -> Settings removes just the Custom Card request from the home page while games carry on; Hide Bingo still hides both, and existing request links and pending requests are untouched.

## [3.26.0] - 2026-09-05

### Added

- A tea room can be locked from a button on its row, optionally with a time (in your own timezone) at which it unlocks by itself; the row reads "Locked until 8:00 PM" or "Locked", and the same fields are on the room's edit form.

## [3.25.0] - 2026-08-31

### Added

- A published festival map can be embedded on another site with an `<iframe>` snippet from its admin page; the embedded map has panning, zoom, the day switcher and stall details, and stays current as stalls change.

### Changed

- Tapping a stall opens its details in a draggable, resizable panel over the map instead of further down the page, leading with whether the stall is open.
- The zoom, Fit and day controls sit in their own bar above the plan, and the legend is gone.
- A stall on a stamp rally is marked with a stamp icon instead of the stamp's artwork, which stays in the stall's panel.
- Festival times read like dates ("Sun, Aug 30, 2026, 8:00 PM - 1:00 AM EST") on festival pages.

### Fixed

- The public festival map no longer opens cropped or too small, and Fit shows the whole plan.
- Closing and dragging the stall panel work again.
- A vendor shows only on the days its hours cover, and a shared stall shows both vendors only when two are really there the same day.
- A stall names a day only when it means something, and the stall type is back on the map under the name.
- The booth page link, selection outline color and label color set in the map editor now save.
- Both tenants of a shared stall are shown in full, and line breaks in descriptions render instead of a literal `<br />`.

## [3.24.0] - 2026-08-28

### Added

- Your browser remembers the stamp rallies you signed up for, for 60 days: returning shows your links again, the rally list marks what you joined, and "Forget these links here" clears them.
- A raffle you have already entered fills in the name you used, so more entries top up your entry instead of starting a second one.

### Changed

- Home world is picked from a list on every form (sign-up, raffle entry, "Find My Links" and the custom card request), and the rally sign-up asks for the name and world separately.

### Security

- "Find My Links" no longer shows a drawing link, only the garapon and how many draws are left; the stamp-card link is still returned.

## [3.23.0] - 2026-08-26

### Changed

- A first visit for a player or public visitor now downloads about a third as much, since the admin pages and Markdown editor are left out (admins still get them offline after one visit), and the winners log loads faster.

### Fixed

- A mistyped current password when changing your own password no longer logs you out.
- The public raffle list shows only enterable raffles.
- Stamps on a rally linked to a festival map are labeled by their stall in the admin tables.
- Four icons that drew as nothing now render: the three Export CSV buttons and the Skip Occurrences heading.
- The festival map and stamp card placement editors are usable without a mouse, and book club row actions have accessible names.
- Stamp Rally and Festival Map Edit and Duplicate wait until the record has loaded, so a quick click can no longer wipe its stamps, prizes or pitches.
- Festival map pitch names are one size across the plan instead of varying with each pitch's height.

### Security

- The Settings page hides the Google Fonts API key and per-club Discord webhook URLs from accounts that are not full admins.
- CSV exports of the stamp and garapon logs can no longer carry a live spreadsheet formula from a participant name.
- Affiliate Carrd and Discord links on the public festival map can no longer use a non-http scheme.

## [3.22.0] - 2026-08-24

### Added

- Festival Map, a new page at the top of the admin Festival section: a titled floor plan with a markdown description, the festival's date ranges and a base image, with a status of In Progress, Published or Closed (only Published reaches the public).
- A visual stall editor draws stalls as circles or rectangles in their own color on the base image; drag to move, resize or rotate them, and positions scale to any screen.
- Each stall names what it offers under its title (Game, Food, Food & Game or Other, where Other takes its own wording such as "Omikuji"), which also seeds its shape and color.
- A stall can hold several occupants, each with its own affiliate, title, description, offering and dates, so a booth that changes hands between days is one shape; "Add another day" adds one.
- A day switcher on the public map, shown when the festival spans more than one date, leads with who is in each pitch that day and dims pitches nobody occupies.
- The public interactive map at `/festival-maps` and `/festival-maps/:id`: drag to pan, wheel or pinch to zoom, and tap a stall for what it offers, its hours, whether it is open now and the affiliate's card; the home page gets a Festival Map card once a map is published.
- A map can carry an optional shortcode such as "obon-2026" so it links as `/festival-maps/obon-2026`, while the id URL keeps working.
- Raffles can be filed under a Festival Map and pinned to one stall, and a pinned raffle appears in that stall's panel while it is open.
- A stamp rally can be linked to a festival map so its stamps are picked from that map's stalls, taking the stall's affiliate and stamp type; on the public map those stalls are ringed with their stamp art, with a "highlight the rally's stalls only" toggle and a link to the rally's sign-up page.
- Closed Garapons, Stamp Rallies and Festival Maps now have the row-level Copy action closed Raffles already had.

### Changed

- Duplicating a stamp rally or raffle no longer keeps its festival link, so next year's copy doesn't file itself under the finished festival.

## [3.21.0] - 2026-08-24

### Added

- Food stamps and game stamps: each stall on a rally card has a type picked in the rally form (Add Food Stamp / Add Game Stamp), and every existing stall is a food stamp.
- Card Completion on the rally form: keep the whole-card rule or require a number of each type, such as 3 food and 3 game stalls.
- The type shows in the rally's Stamps table, the stamp log and the participant's Stalls list, and the rally detail states what finishes a card.
- With a per-type rule, the participant's card shows progress per type ("1 of 3 food stamps - 0 of 3 game stamps collected") and a notice when the card can no longer be finished.

### Changed

- A complete card can keep collecting from stalls still open when the rally counts types, instead of locking the participant out.

## [3.20.0] - 2026-08-24

### Added

- Close / Reopen on a raffle, next to Duplicate, so a raffle with no entries or a details-only raffle can be taken off the public list; closing asks first, and neither touches a recorded winner.
- Duplicate on raffles, stamp rallies and garapons opens the create form pre-filled from an existing item, with `(Copy)` added to the title and the old run's dates cleared; issued cards, drawing links, draw logs and raffle entries stay with the original.
- Garapon and Stamp Rally show open counts in the admin sidebar.
- An "Entries Paid For" box in the raffle payment dialog records a part payment and shows how many entries remain unpaid.

## [3.19.0] - 2026-08-21

### Added

- Three raffle entry types on the raffle form's new Entry Type picker: Details Only (no sign-up form, instructions shown under "How to Enter"), Single Cost per Entry (the original behavior) and Custom Cost per Entry (a price per entry, which also sets the per-player limit).
- The public raffle page lists a custom raffle's price ladder with running totals, the sign-up form's Total Cost follows it, and raffle cards name the pricing.
- Recording a payment can waive part of the cost: the Paid button opens a dialog showing the entry's tickets, cost, amount already waived and amount outstanding, and the admin Add Entry row takes a waived amount too.
- Partly paid entries are visible: the entries table reads `3 (1 paid)` with a Partial pay button, and the Cost column shows `-X waived = Y`.
- A "Hide Bingo" switch in System -> Settings removes Join Bingo and the Custom Card request from the public home page while no game is running, leaving existing `/play/:cardId` and `/card-requests` links working.
- A "Where to Pay" image on raffles, shown to players with the sign-up instructions and on the confirmation after signing up.
- An "Already Entered?" search on the raffle page reports each match's name, world, entry count and payment status, and "Use this name" fills the form with that exact spelling so a near-miss doesn't start a second entry.

### Changed

- Custom Card now sits directly under Join Bingo on the home page.
- Stamp Rally sign-up links open in a new tab, and the warning reads "Save these links or keep this page open."
- The raffle sign-up confirmation leads with Amount Due and adds an "Already Covered" line for a returning entrant, and Max Entries Per Person is capped at 100.

### Fixed

- A long price ladder no longer overruns the raffle card.
- A raffle with a large per-player allowance no longer freezes the page while pricing an entry.

## [3.18.0] - 2026-08-11

### Added

- Public Stamp Rally sign-up: `/stamp-rallies` lists rallies open for sign-up, `/stamp-rallies/:id` is one rally's linkable sign-up form, and `/stamp-lookup` finds a participant's links; the home page shows a Stamp Rally card only while a rally is open.
- Sign-up asks for a full `Firstname Lastname @ World` name, with one card per name per rally; a repeat sign-up is sent to the lookup page.
- After signing up, the page shows the stamp card link and, when the rally has one, the Garapon draw link, each with a copy button and a warning that these links are the only way back in.
- The stamp rally form has a "Public sign-up" toggle (off by default), and the garapon form a "Default Draws" field for the allowance a self-service sign-up issues.
- The markdown editor has an emoji button.

### Changed

- The markdown editor keeps its formatting controls in a bar at the top, limited to formatting Discord can render.

## [3.17.0] - 2026-07-28

### Added

- Admin tables have banded rows and a hover highlight, and Manage Cards, the Winners Log, Server Logs and the garapon and rally logs let you drag a column's edge to resize it.
- Manage Cards and the Winners Log have row checkboxes and a "Delete N selected" action, with the header checkbox selecting every row matching the current filter.
- The garapon draw log can be filtered to a single prize, and the Winners Log, garapon draw log and rally stamp log export as CSV (every matching row, in the current sort order).
- A Konami code on the player board (up, up, down, down, left, right, left, right, B, A) clears every stamp and swells Drani's grin over the screen; it respects reduced motion.

### Changed

- A visual pass aligns the app with the senpan.cafe website (square corners, no shadows, Montserrat body text, uppercase display-font titles, icons in place of text glyphs), and the home page now has a centered logo masthead with Join Bingo as the primary panel; no theme color changed.
- The player's "It's Yoever" controls are one row, `It's Yoever: [Effects] [Sounds]`, and turning Effects off locks Sounds.
- Every table has the same toolbar order (search, per-page selector, count, actions), and tables sort across the full list rather than just the visible page.
- The theme editor's live preview shows the app's real panels, buttons, badges and board, so the contrast report matches what players see.

### Fixed

- Success and error text, including "request submitted", "you're entered" and "Sent to players!", was nearly invisible on every theme and is now readable.
- Page titles sat off-center on pages with a Back button, and pattern previews had uneven cell spacing.
- Three Server Logs buttons showed no fill, and buttons ignored a theme's accent hover colors.
- The connection-status dot kept pulsing for players who asked for reduced motion, and stamp-rally stall badges had unreadable white text on every theme.

## [3.16.0] - 2026-07-24

### Added

- The tea-room form has an optional Room owner field naming the character who owns the room, shown in the plugin's tea-room table and the public tea-room API.

## [3.15.0] - 2026-07-24

### Added

- The affiliate form has an optional Subtitle under Name, shown beneath the name in the affiliates list.
- Accounts with the Images permission get an Upload button beside every image picker's category selector and can drop files on the thumbnail grid, so a missing image no longer means leaving the form.

### Changed

- Image pickers list images alphabetically by file name (digit-aware) instead of newest first.

## [3.14.1] - 2026-07-21

### Changed

- Stacked dialogs behave correctly: only the top one reacts to Escape or holds focus.
- The admin sidebar sections, the pattern delete, rename and collapse controls and expandable table rows work from the keyboard and screen readers.

### Fixed

- Moving between admin pages no longer drops the live connection, so draws, winners and log updates in the gap aren't missed.
- A re-delivered draw no longer double-counts a number or replays its chime, and the "Live" badge no longer flashes "closed" during a deliberate reconnect.
- Fast navigation could show an older response over a newer one (Carrd folders, public raffle details, stamp-rally panels).
- Double-clicking the custom card request submit button no longer sends it twice.
- The player board recovers from corrupted saved stamps and keeps a stamp opacity of 0.
- The draw hotkey (Space/Enter) no longer fires behind a dialog or while a button-like control is focused.
- Loading the admin login or register page while signed in now redirects instead of showing the form.

### Security

- Theme values in the editor preview and theme flourish artwork are sanitized in the browser so a hostile theme can't inject CSS or script.

## [3.14.0] - 2026-07-20

### Added

- The New Game form has an "Auto-draw numbers" toggle with a "Time Between Calls" selector (10s to 5m) so the server draws a number every interval; during a live game an Auto-Draw On/Off button and interval selector change it at any time.
- Game Presets have the same Auto and Time Between Calls fields, which applying a preset pre-fills.

### Changed

- The half-time prompt appears on every admin screen at once for any draw; auto-draw pauses at half-time and when a winner is recognized, and "No mini-game" resumes it.
- The Current Game view leads with Draw Number, Delay and End Game, and moves Auto-Draw, It's Yoever and Winner Sound into a collapsible Game Settings panel.
- The Current Game "Live" badge and sidebar live-game dot are green instead of red.

### Fixed

- Several buttons and notices (the Images and Carrd Save buttons, the theme editor's contrast warning, the version-mismatch flag) showed a blank space instead of their icons.

## [3.13.0] - 2026-07-19

### Added

- A public theme picker in the site footer: themes marked Public in the Themes editor can be chosen by each player and are remembered per browser, with a "Default" option that follows the admin's active theme.
- A Personal Card Requests page (`/card-requests`, linked from the home page) where a player enters a character name and world, builds a 5x5 card by hand or with Generate Random, picks a custom 6-character card ID, and sees the gil cost and terms before submitting.
- Manage Cards shows a hollow star for a pending custom card, a filled star for an approved one and a lock for a Protected card, with Approve and Protect/Unprotect row actions; Delete All now keeps Protected cards.
- A Custom Card Cost setting (System -> Settings -> Gameplay), the gil price shown on the Personal Card Requests page.
- The Called Numbers tracker dims any BINGO column the game's win patterns never use.

## [3.12.0] - 2026-07-16

### Changed

- The Plugin version in the admin sidebar footer now reflects the version currently published to the plugin repository.

## [3.11.0] - 2026-07-16

### Added

- The Garapon drawing page shows a "View your Stamp Rally card" link when the garapon is tied to a stamp rally and the player holds a linked card.

## [3.10.0] - 2026-07-12

### Added

- The stamp-rally editor has a "Where to Redeem" image picker, usually a screenshot, shown on the participant's card with the redeem instructions once the card is complete.

## [3.9.0] - 2026-07-12

### Added

- The Images tab shows a percentage bar while files upload, then "Processing...", instead of a spinner that looked stuck.

### Fixed

- Large or multiple image uploads over a slow connection were cut off after 30 seconds with "Request timed out. Please try again."; font, Carrd and book-club uploads had the same problem and now take as long as they need.

## [3.8.0] - 2026-07-12

### Added

- Affiliates has a shared Discord webhook on a Webhook sub-screen and a Post button on each row that posts the affiliate as an embed.
- The affiliate list is drag-sortable with a persistent order, and each row shows the logo (or screenshot), an embed-color swatch and Discord, Carrd and open-times badges.
- The affiliate form has fields for an embed accent color, a Discord Link and a Carrd Link.

## [3.7.0] - 2026-07-11

### Added

- An "It's Yoever" button on the player board: while a game is running and the reaction is on, a player triggers a sound and a bouncing head image on every connected screen, captioned with their name, followed by a cooldown (default 3 minutes) that survives a refresh.
- Two per-device toggles, "Show It's Yoever effects" and "Play It's Yoever sound", on the player board and the admin Game tab.
- In a live game the Game tab has an on/off switch for the reaction and a "Yoevers: N" counter, both reset for each new game.
- An "It's Yoever" Cooldown (seconds) setting in Gameplay, 0 to 3600, where 0 means no limit.
- The Frontend, Backend and Plugin versions in the admin sidebar footer open their changelog in a modal, and the Plugin version is new.

### Fixed

- Saving a numeric setting failed with "Invalid JSON."

## [3.6.0] - 2026-07-10

### Added

- A Tea Rooms page (Senpan Tea House -> Tea Rooms) with a drag-orderable list of bookable rooms, each with a name, room number, gil price per half hour, hashtags, description, status flags and image, and row actions to post to Discord, open/close, discount, copy the API link, edit and delete.
- A Webhook sub-page stores the shared Discord webhook the rooms post to, and the page is gated by a new `teahouse-tea-rooms` permission.
- A posted room's Discord embed shows the name, description, cost (halved with a "Currently Discounted!" note when discounted), room number and Open/Closed status.

## [3.5.0] - 2026-07-07

### Added

- The Server Logs viewer has a User column naming who made each request: an admin's username, a verified bot's name, or "-" for anonymous traffic.

### Fixed

- Admins without image access got a 403 error toast on every image change, and a renamed or deleted image category raised an "Unknown image category" toast on later updates.

### Security

- A font name or header font containing characters that could break out of CSS is refused and replaced with the default header font.

## [3.4.0] - 2026-07-05

### Added

- A Server Logs page (System -> Logs, admin-only): a live-tailing viewer with colored method and status badges, a minimum-level filter, text search, a pause/resume "Live" toggle, a per-page selector and pagination, with each line expanding to its full JSON on click.
- A Debug On/Off button changes the server's log level without a restart.

### Fixed

- An error with no JSON body, such as an empty or HTML 502 from the gateway, now reads `Request failed (HTTP 502)` instead of a bare `Request failed`.

## [3.1.0] - 2026-07-03

### Changed

- The image picker in the announcement, raffle, garapon, affiliate, stamp-rally and theme-flourish editors browses the whole image library through its own category dropdown, opening in the selected image's category (flourish pickers offer only `.svg`).
- Every image category can now be renamed and deleted, and the "Permanent" badge is gone; deleting a category still removes its folder and files.
- Open image pickers pick up another admin's uploads live.

## [3.0.0] - 2026-07-02

### Added

- An "Embed on External Sites" panel on Font Upload copies a permanent `kit.css` `<link>` snippet for Carrd sites, each receiving only the fonts whose allowed sites include it; a font's Copy URL button copies a tokenized link that expires in 1 to 2 weeks.
- A live-preview format switch previews a font in each of its actual formats.

### Changed

- Uploaded fonts load from rotating same-origin links instead of static `https://fonts.senpan.cafe/<file>` URLs, so the font picker and player-facing fonts work regardless of any external allowlist.
- Font Upload is organized around families: files sharing a base name appear as one font, the table shows CSS Name, Serves, Modified and actions, and an Edit modal holds the CSS name, served-version picker, allowed-sites list and per-file rename and delete.

## [2.2.0] - 2026-07-02

### Added

- The login page offers a usernameless "Sign in with a passkey" option, and every account can add, name and remove passkeys under User Options -> Add Passkey, alongside the password.
- The public raffle sign-up shows the Cloudflare Turnstile bot check, and requires it, when Turnstile is configured.

## [2.1.0] - 2026-07-02

### Changed

- Clickable cards, chips and collapsible headers work from the keyboard and screen readers.
- Pattern and announcement drag-and-drop no longer needs `unsafe-eval`, so the site can enforce a strict Content-Security-Policy.

### Fixed

- Switching quickly between raffles, garapons, stamp rallies or book-club lists could leave the wrong record showing.
- Removing a row from a repeating list (garapon prizes, affiliate hours and owners, announcement buttons, reading-list sources) could leave the inputs showing the wrong row's values.
- API requests now time out after 30 seconds instead of leaving a spinner forever on a hung network.

### Security

- The post-login `?redirect=` value is checked to be a same-origin path, and a 401 now clears the whole signed-in session so stale page permissions can't linger.

## [2.0.0] - 2026-06-30

### Changed

- The app uses the REST resource paths introduced in backend 2.0.0, and requires backend 2.0.0 or later.

## [1.5.2] - 2026-06-30

### Changed

- No user-visible changes.

## [1.5.1] - 2026-06-30

### Fixed

- A corrupted saved board in the browser, or a full browser storage, could break loading stamps or stamping a cell; a bad saved board now starts clean and a full storage no longer throws.

## [1.5.0] - 2026-06-29

### Added

- Personal access tokens (User Options -> Access Token): an account can generate a token so an external client, such as a Dalamud plugin, can sign in as that account with its page permissions. The secret is shown once with a copy button, and the token can be regenerated or revoked.

## [1.4.0] - 2026-06-29

### Added

- A Garapon can link to an open Stamp Rally; issuing a drawing link then also issues a stamp card sharing the same token, with a copy button for each in the drawing-links table.
- Stamp rallies have an open or closed status separate from the date window: an Open card grid and a Closed table with Close/Reopen, where a closed rally is read-only and not offered for Garapon linking.
- Each open rally card shows "X/Y stalls active" and a Manage stalls panel to pause or resume vendor stalls.

## [1.3.1] - 2026-06-29

### Changed

- Reordered the items within each admin sidebar section.

## [1.3.0] - 2026-06-29

### Added

- A Stamp Rally page (Festival -> Stamp Rally) for authoring stamp-rally events: a card background and "not stamped" placeholder, availability window, markdown details and "How to Redeem" instructions, and stamps and prizes placed with a visual drag, resize and rotate editor.
- Each stamp links to an affiliate stall (or Senpan Tea House), has a password and an optional active window, and can be paused and resumed.
- Admins issue each participant a tokenized `/stamp-card/<token>` link; participants enter stall passwords to collect stamps, and a completed card reveals its prizes and redeem instructions.
- A per-event View Logs page lists every collection (participant, stall, time) and updates live.
- Three new image categories (Stamp Cards, Stamp Stamps, Stamp Prizes) and a `festival-stamp-rally` page permission.

## [1.2.0] - 2026-06-29

### Added

- An Affiliates page (Senpan Tea House -> Affiliates) for partner establishments: name, owners, location, opening hours across time ranges under one timezone, markdown details, and a logo and screenshot picked from two new image categories; gated by a new `teahouse-affiliates` permission.

## [1.1.1] - 2026-06-28

### Added

- The hidden registration form shows the Cloudflare Turnstile bot check too, gated the same way as the login form.

## [1.1.0] - 2026-06-28

### Added

- The admin login shows a Cloudflare Turnstile bot check and requires it when the server has a Turnstile site key.

## [1.0.0] - 2026-06-28

### Added

- A version readout in the admin sidebar footer showing the frontend and backend versions, with a flag when their major versions differ.
- A WCAG 2.1 contrast report in the theme editor: a live audit of the app's text and background pairings with AA and AAA verdicts, updating as colors change.
- A token-based theme editor with a collapsible live preview, per-token help text and color pickers (alpha-capable for translucent tokens).

### Changed

- All built-in themes were retuned for contrast, and a Toji theme was added.

### Removed

- The CodeMirror free-form CSS theme editor; themes are now structured tokens.

[Unreleased]: https://github.com/jwill89/app-senpan-suite/compare/v5.26.0...HEAD
[5.26.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.25.0...v5.26.0
[5.25.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.24.0...v5.25.0
[5.24.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.23.0...v5.24.0
[5.23.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.22.2...v5.23.0
[5.22.2]: https://github.com/jwill89/app-senpan-suite/compare/v5.22.1...v5.22.2
[5.22.1]: https://github.com/jwill89/app-senpan-suite/compare/v5.22.0...v5.22.1
[5.22.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.21.0...v5.22.0
[5.21.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.20.0...v5.21.0
[5.20.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.19.1...v5.20.0
[5.19.1]: https://github.com/jwill89/app-senpan-suite/compare/v5.19.0...v5.19.1
[5.19.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.18.0...v5.19.0
[5.18.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.17.0...v5.18.0
[5.17.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.16.0...v5.17.0
[5.16.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.15.0...v5.16.0
[5.15.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.14.1...v5.15.0
[5.14.1]: https://github.com/jwill89/app-senpan-suite/compare/v5.14.0...v5.14.1
[5.14.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.13.0...v5.14.0
[5.13.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.12.0...v5.13.0
[5.12.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.11.0...v5.12.0
[5.11.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.10.0...v5.11.0
[5.10.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.9.0...v5.10.0
[5.9.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.8.1...v5.9.0
[5.8.1]: https://github.com/jwill89/app-senpan-suite/compare/v5.8.0...v5.8.1
[5.8.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.7.1...v5.8.0
[5.7.1]: https://github.com/jwill89/app-senpan-suite/compare/v5.7.0...v5.7.1
[5.7.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.6.0...v5.7.0
[5.6.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.5.0...v5.6.0
[5.5.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.4.0...v5.5.0
[5.4.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.3.0...v5.4.0
[5.3.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.2.0...v5.3.0
[5.2.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.1.0...v5.2.0
[5.1.0]: https://github.com/jwill89/app-senpan-suite/compare/v5.0.1...v5.1.0
[5.0.1]: https://github.com/jwill89/app-senpan-suite/compare/v5.0.0...v5.0.1
[5.0.0]: https://github.com/jwill89/app-senpan-suite/compare/v4.1.0...v5.0.0
[4.1.0]: https://github.com/jwill89/app-senpan-suite/compare/v4.0.0...v4.1.0
[4.0.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.32.0...v4.0.0
[3.32.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.31.1...v3.32.0
[3.31.1]: https://github.com/jwill89/app-senpan-suite/compare/v3.31.0...v3.31.1
[3.31.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.30.0...v3.31.0
[3.30.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.29.0...v3.30.0
[3.29.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.28.0...v3.29.0
[3.28.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.27.0...v3.28.0
[3.27.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.26.0...v3.27.0
[3.26.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.25.0...v3.26.0
[3.25.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.24.0...v3.25.0
[3.24.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.23.0...v3.24.0
[3.23.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.22.0...v3.23.0
[3.22.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.21.0...v3.22.0
[3.21.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.20.0...v3.21.0
[3.20.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.19.0...v3.20.0
[3.19.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.18.0...v3.19.0
[3.18.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.17.0...v3.18.0
[3.17.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.16.0...v3.17.0
[3.16.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.15.0...v3.16.0
[3.15.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.14.1...v3.15.0
[3.14.1]: https://github.com/jwill89/app-senpan-suite/compare/v3.14.0...v3.14.1
[3.14.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.13.0...v3.14.0
[3.13.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.12.0...v3.13.0
[3.12.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.11.0...v3.12.0
[3.11.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.10.0...v3.11.0
[3.10.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.9.0...v3.10.0
[3.9.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.8.0...v3.9.0
[3.8.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.7.0...v3.8.0
[3.7.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.6.0...v3.7.0
[3.6.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.5.0...v3.6.0
[3.5.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.4.0...v3.5.0
[3.4.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.1.0...v3.4.0
[3.1.0]: https://github.com/jwill89/app-senpan-suite/compare/v3.0.0...v3.1.0
[3.0.0]: https://github.com/jwill89/app-senpan-suite/compare/v2.2.0...v3.0.0
[2.2.0]: https://github.com/jwill89/app-senpan-suite/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/jwill89/app-senpan-suite/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/jwill89/app-senpan-suite/compare/v1.5.2...v2.0.0
[1.5.2]: https://github.com/jwill89/app-senpan-suite/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/jwill89/app-senpan-suite/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/jwill89/app-senpan-suite/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/jwill89/app-senpan-suite/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/jwill89/app-senpan-suite/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/jwill89/app-senpan-suite/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/jwill89/app-senpan-suite/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/jwill89/app-senpan-suite/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/jwill89/app-senpan-suite/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/jwill89/app-senpan-suite/releases/tag/v1.0.0
