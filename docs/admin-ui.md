# Admin pages: one layout

How the admin's lists, item pages and forms are laid out, so that a person who knows one system knows the next. Read it before building or changing an admin page. The look of each piece comes from the theme and the component kit; this file says what goes where.

**The premise: similar pages behave alike.** Two pages that do the same job put the same things in the same places, under the same names. A page with a job of its own (Exempt, below) keeps its own shape, and still takes the parts it shares: the item header, the action order, the option rows and the save bar.

## Who follows this

| System | List | Item page | Form |
| --- | --- | --- | --- |
| Raffles | On it | On it | On it |
| Gil Lottery | On it | On it | On it |
| Garapon | On it | On it | On it |
| Stamp Rally | On it | On it | On it |
| Gpose Booth | On it | On it | On it |
| Ema Plaques | On it | On it | On it |
| Festival Map | On it | On it | On it |
| Forms | On it | On it: it is edited there | Its Settings tab |
| Tea Rooms, Affiliates, Announcements, Presets, Book Clubs | Their own, most put in order by hand | None | On it |

Update the table in the change that moves a system.

## The list: Current and Closed

Every system whose items open and close has the same page, built from `RecordList`:

1. **The header**: the system's name, then Copy Link where the system has a public list page, then **New &lt;thing&gt;** in green with a plus. One search under it covers both tables.
2. **Current &lt;things&gt;**: a table of every item that isn't closed.
3. **Closed &lt;things&gt;**: the same table for the closed ones.

Both tables have the same shape, so nothing is learned twice:

- The first column is the item: its picture, and its title as a button that opens it, with a line under the title for what it costs or how it works.
- A current item then says where it stands in words: **Open**, **Scheduled** before its dates, **Dates passed** after them, and what a system adds (a map's **In progress** and **Published**, a form's **Draft** and **Full**). Never an icon alone, and never in a box, which would read as a chip to press: `StatusText` draws the words in the status's color, here and wherever else a table, a list or a public page marks something out. `lib/records.ts` holds them all.
- The next columns are the system's own (a pot, a winner, its cards), then **Dates**, or **Created** for a system whose items have no dates (`undated`), or a column of the system's own in their place (`when`: a map's days). A column that something can be done to holds the button for it: a rally's Stalls opens a dialog that pauses them.
- The last column is its actions.
- Each table is sorted and paged the same way, and draws as cards on a phone.
- A date breaks between its day and its time, never inside either: a cell draws it with `MomentText`.
- What belongs to the whole system rather than one item (the site's gpose types) has its button in the header, between Copy Link and New (the `tools` slot).

### Everything everyday is done from the list

An admin opens an item to work on what is inside it (its entries, its winner), never just to reach a button. So each row carries every action the item page has, in one order, built by `RecordActions`:

| Order | Action | Color | Shown |
| --- | --- | --- | --- |
| 1 | The system's own (Drawing Links, Draw Log, Cards, Stamp Log, Publish), each a `RecordAction` | Outlined | Where it applies |
| 2 | Edit | Green | Until the item is closed, and not on a page the item is edited on |
| 3 | Duplicate | Outlined | Always |
| 4 | Copy Link, or Make Link for a form without one | Outlined | Where the item has a public page |
| 5 | Close, or Reopen once closed; Open for a draft, in green | Amber | Always |
| 6 | Delete | Red | Always |

- A row draws them as icons, each named in full for a screen reader and on hover ("Edit Tea Set Raffle"). On a phone, and on the item page, they carry their words.
- They are never folded into a menu. Six or seven take two lines where the table is too narrow for one, in the same order.
- The item page's toolbar is the same component, so the order can't drift.
- Close and Delete ask first, name the item, and say what they do.
- Duplicate opens the form on a copy: "(Copy)" on the title, no dates and no festival.

## The item page

`SubPageHeader` with the title, its `RecordStatus` in the `status` slot, and Back (`useRecordScreens` keeps where each part was opened from, the list or the item, and Back returns there); then `RecordActions` with its words; then what the system holds, the thing to act on first (the pot, the winner), the list of entries last.

A list long enough for a page of its own (drawing links, cards, a log) has one, opened from the row as well as the item page and titled "Cards - &lt;item&gt;". What adds to it comes first, in a box, then the table, newest first. A row that can't be deleted yet keeps its button, disabled, with a line over the table that says when it can be.

A table on an item page draws each row as a card where it hasn't room (`stack-below`). A checkbox that shows more rows (Show finished) sits with the heading or the buttons over the table, not loose among its filters. Where the row's own words open it, they are a button that reads as a link (`.record-open`), so it is never off the end of a wide table.

## The form

`RecordForm` draws the header and the save bar, and its groups are `FormSection`s, each in a box of its own; a `half` one shares its row with the next, where there is room for two. The groups come in this order, under these names. A system leaves out what it has none of; it doesn't rename or reorder them.

| Order | Group | Holds | Width |
| --- | --- | --- | --- |
| 1 | **Basics** | Title, Description, and the picture or pictures beside them | Full |
| 2 | **Dates** | Opens and Closes | Half |
| 3 | **Festival** | Festival, and the Stall once one is picked; or, where there is no Stall (a rally), the switch that says whether visitors can sign up | Half, beside Dates |
| 4 | The system's own, named for what it holds: **Entries**, **The Pot**, **Draws**, **Prizes**, **Stamps and Prizes** | How it works | Full, or half where two sit together |
| 5 | **Signing Up**, or **Redeeming** where a finished card is handed in | Rules, instructions, and the Where to Pay or Where to Redeem picture | Full |
| 6 | **Discord Post** | What only the item's Discord post shows: Embed Color, links, a role to tag, a small picture | Full, or half |
| 7 | **Preview** | The post as Discord draws it, live, on a form whose item is posted there (`DiscordPostPreview`) | Full |

### Fields

- **One name for one thing.** Title (Name, for a place or a preset), Description, Image, Opens, Closes, Festival, Stall, Rules, Sign-up Instructions, Where to Pay, Discord Webhook, Embed Color, Time Zone. Not "Available From" or "Details". An announcement's Starts and Ends are the times of the event it tells of, not when it opens.
- **Fields that are decided together sit together**: two dates, a price and its limit, a share and the other share. `.form-line` sets short fields side by side, `.form-columns` long ones.
- **A field is as wide as what goes in it.** A number or a date doesn't stretch across the page.
- **Two long texts share a row**, so a form isn't a column of tall boxes.
- **A field and the rows under it end level.** Inside a form a field takes its column's whole width; a number or a color keeps its own.
- **Nothing is squeezed, and nothing leaves a hole.** The picture beside the title and description is 20rem wide, the least its picker reads well in, and the description grows to end level with it. Where there is no long text to grow (an Ema board), the picker takes a row of its own under the fields, its library beside its preview.
- **A hint is one line**, and only where the label can't say it.
- **A repeating row** (prices, prizes, buttons, opening hours) ends in a red trash button, and one green **Add &lt;thing&gt;** sits under the rows at the start. Rows of several fields are `.record-rows`: the fields' names show once, over the first, and each row is a box with its own names on a phone.
- **Things placed by hand** (stamps on a card) sit in a `.form-arranger`: the card, what the one picked is beside it, and where and when it goes under it. Every drag has a number field that does the same, so the keyboard reaches it all.
- **One of several things with a form of its own** (a stall's occupant) is a `.form-box`, its name and its trash button on the first line.
- **A festival's days and a stall's hours** are the same rows, `EventTimesField`.

### Options are never hidden

An on or off choice is an `OptionRow`: a box the width of its group with the option's name, a line on what it does, and a switch that says On or Off. It sits in the group it belongs to, never loose at the end of a form, and never as a bare checkbox beside other text. Several go side by side in an `.option-list`. What an option needs once it is on sits under it, tied to it by the same edge (`.option-fields`). Every form's options are drawn this way; a list's filter, a live game's controls and a long list to tick (permissions, patterns) stay checkboxes. A choice between a few ways of working (an entry type) is a segmented control with a line on the one chosen.

### Size

A form should fit in about a screen and a half at 1280 px wide. If one grows past that, look first for a full-width field that could share its row. The space inside a box is 20 px and between boxes 16 px: enough to tell the groups apart at a glance, without pushing the next one off the screen.

### Saving

The save bar is stuck to the foot of the screen while the form is longer than it, so Save is always in view: whether anything has changed at its start, then **Cancel** and **Save &lt;thing&gt;** at its end. The words are the same for a new item and an edited one. Save is never grayed out for a missing field: pressing it says what is missing beside the field, and goes to the first. A field made of several controls (`FieldGroup`) takes an `error` and the focus itself, and a form that shows one part at a time (a map's stalls) brings the part at fault up on `refused`.

A form edited on its own page (Forms) keeps the same bar on its Settings, with **Discard** in Cancel's place, since there is nowhere to go back to.

A row that saving would drop (a button with no link, opening hours with no opening time) is marked as missing something instead, so nothing typed is lost without a word. A form left open is never refilled because another admin changed the list behind it.

After saving, an edit opened from the item page goes back to that page, and anything else goes back to the list.

## Exempt

These have a job no other page has, and keep their own shape: the stamp card and festival map placement editors, the Ema designer, the theme editor, the form builder's questions, the bingo game, and Settings. A pattern's form follows it, with its squares as the second group.

## Before calling a page done

Look at it with real content, at 1280, 1720 and 390 px: a long title, uploaded pictures of every shape, a table with rows in it, a date in every date field. A placeholder hides what a real picture does to a layout. Nothing may be cut, broken mid-word, off the screen or a letter wide, and no group may have a hole a field could fill.
