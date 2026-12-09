# Book a Call and Shift Schedule

A static page where visitors book a 60-minute call, plus a private shift schedule for managing client work blocks. The page runs on GitHub Pages. A Cloudflare Worker (with a D1 database) handles the API, and a Google Apps Script web app handles Google Calendar, Gmail, and Google Sheets.

## Contents

- [What it does](#what-it-does)
- [Files](#files)
- [How the parts connect](#how-the-parts-connect)
- [Booking page](#booking-page)
- [Private shift schedule](#private-shift-schedule)
- [Public shift schedule](#public-shift-schedule)
- [Cloudflare Worker](#cloudflare-worker)
- [Google Apps Script](#google-apps-script)
- [Google Sheet](#google-sheet)
- [Security](#security)
- [Setup](#setup)
- [Changing the rules](#changing-the-rules)
- [Known notes](#known-notes)

## What it does

| Page | URL | Who uses it |
|---|---|---|
| Booking page | `book-a-call.html` | Visitors |
| Private shift schedule | `book-a-call.html#shift` | The owner, after login |
| Public shift schedule | `book-a-call.html#shift-schedule` | Anyone, view only |

All three views live in one HTML file. The hash in the URL decides which one shows. Two round buttons at the bottom right of the booking page open the private schedule (calendar icon) and the public schedule (eye icon) in a new tab.

## Files

| File | What it is |
|---|---|
| `book-a-call.html` | Page markup for the booking form, the private schedule, and the public schedule |
| `book-a-call.css` | Styles for all three views. Palette: maroon, forest, teal, plum, cream. Fonts: Montserrat and Lato from Google Fonts |
| `book-a-call.js` | Browser logic. Two scripts in one file: the booking page, and the shift schedule (private and public) |
| `book-a-call-worker-javascript.js` | Cloudflare Worker: API, D1 access, login, signed session tokens |
| `book-a-call-gas-script.js` | Google Apps Script: creates calendar events, sends email, reads free/busy, syncs time blocks, syncs sheet credentials, writes the activity log |
| `secrets-book-a-call-html.txt` | Notes on which secrets exist. See [Security](#security) |

The HTML loads the CSS and JS from `./assets/assets-scheduler/`, and the favicon from `./assets/gdlcfavicon2.png`. The footer links to `./home.html#contact-information`.

## How the parts connect

```
Browser (GitHub Pages)
   |
   v
Cloudflare Worker  <---->  D1 database
   |   ^
   |   |  (credential sync, token in the request body)
   v   |
Google Apps Script web app  ---->  Google Calendar, Gmail, Google Sheet
```

- The browser only talks to the Worker.
- The Worker talks to Apps Script through the `BOOK_A_CALL` URL, sending `BAC_TOKEN` in every request body.
- Apps Script calls the Worker's `/api/sync-credentials` route to push sheet logins into D1.

## Booking page

### Availability

All availability is defined in UTC and converted to the visitor's timezone.

- Blocks start at 13:00 UTC on Monday through Friday and run 13 hours (through 02:00 UTC the next day).
- Slots are 60 minutes with a 30-minute buffer, laid out in one chain from the first minute of the block.
- A slot must start at least 24 hours from now and no more than 3 days ahead.
- A day with 4 taken slots shows as "Fully booked".
- A slot shows as "Taken" if it is already booked in D1 or overlaps a busy event on the owner's Google Calendar.
- The page refreshes the taken list every 2 minutes. If the list changes while someone is filling in the form, the Worker still checks again at booking time.

### Timezones

The page matches the browser's UTC offset to a list of 13 zones (Hawaii through Australian Eastern Daylight Time). If nothing matches, it falls back to UTC+0. A dropdown lets visitors preview another zone. Booking times are always stored in UTC.

### Form

| Field | Rule |
|---|---|
| First name, last name | Required, 80 characters at most |
| Email | Required, valid format, 200 characters at most |
| WhatsApp number | Country code dropdown (`+1`, `+44`, `+61`), then digits only: 10 digits for `+1` and `+44`, 9 digits for `+61` |
| Goal | At least one of: Driving Traffic, Generating Leads, Driving Sales, Building Brand Awareness |

The country code is preselected from the detected timezone: UTC-10 to UTC-5 gives `+1`, UTC+0 gives `+44`, and UTC+8 and above gives `+61`.

### What happens on "Book appointment"

1. The browser sends the details to `POST /api/book`.
2. The Worker checks every field, checks the slot against the availability rules, and asks Apps Script for fresh free/busy data.
3. The Worker inserts the booking into D1. The `start_utc` column is unique, so two people cannot claim the same slot.
4. The Worker calls Apps Script, which creates a Google Calendar event with a Google Meet link, invites the visitor, and emails the visitor a confirmation (the owner is on bcc).
5. The Worker saves the Meet link and event ID on the D1 row.
6. If step 4 fails, the Worker deletes the D1 row and returns an error, so the slot opens up again.

The calendar event has these settings: marked Busy, public visibility, guests cannot modify the event, guests can invite others and see other guests, email reminder 24 hours before, popup reminder 1 hour before. The event location is the visitor's `wa.me` WhatsApp link.

## Private shift schedule

Open `book-a-call.html#shift`. After login, the page shows a client sidebar on the left and a week calendar on the right.

### Login

- Username and password are checked by the Worker against D1.
- Passwords are stored in D1 as PBKDF2 hashes (SHA-256, 100,000 iterations, random salt).
- A successful login returns a signed token valid for 12 hours. The browser keeps it in `localStorage` (key `bac-shift-session-v1`), so a refresh keeps you logged in until it expires.
- Only the username in `OWNER_USER` (`gladyslacia`) can log in.
- If the credentials table holds more than one user, login is disabled and any open session ends.

### Clients

The `+` button in the sidebar adds a client. Each client has:

| Field | Notes |
|---|---|
| Client | Name |
| Rate Option | Hourly, Daily - 4 hours, Weekly - 16 hours, Every 15 days - 80 hours full time, Monthly - 173.33 hours full time |
| Timezone | The zone the dates and shift were entered in |
| Currently working with this client | Removes the end date |
| Start Date, End Date | Between 2022-01-01 and 2052-01-01. Saturdays and Sundays cannot be picked |
| Shift Schedule | One of 17 intervals defined in UTC, shown in the client's timezone |

Rules the form applies:

- Every 15 days and Monthly rates take 8-hour shifts only. The other rates take the shorter shifts.
- Once the dates are set, the shift list only offers intervals that do not overlap other active clients, events, or sleep on any day the shift would repeat.
- Total hours across active clients cannot pass 12. At 12 the add button disappears, and any client above the limit shows "High Load Client" with the excess hours.
- Weekly hours caps per rate: Hourly 20, Daily 20, Weekly 16, Monthly 40. Every 15 days allows 80 hours per 15-day window and 40 hours in any one week.
- Hourly, Daily, Every 15 days, and Monthly blocks fall on Monday to Friday (UTC). Weekly blocks can fall on any day.
- Editing the rate, dates, shift, or timezone clears any moved blocks.

Each client tab has a status button (Active or Inactive), plus delete and edit buttons for active clients. Inactive clients move to the bottom of the list. Status changes and deletes ask you to type a confirmation word.

### Blocks on the calendar

| Button | Available when | What it does |
|---|---|---|
| Move | Weekly rate, block not resting or absent | Shows "Move here" targets on free days in the same week |
| Rest | Block not absent | Asks for a reason, hatches the block |
| Do Not Disturb | Block is resting | Type `UNREST` to clear it |
| Present / Absent | Active client | Absent asks for a reason and type `ABSENT`; marking present again asks for `PRESENT` |

### Sleep and events

- **Add sleep**: 15-minute steps, up to 8 hours per date. Dates that already hold 8 hours cannot be picked.
- **Add event**: name, date, and From/To times in 15-minute steps.
- Both only offer times that do not collide with active client blocks, other events, or sleep.
- Times are entered in the timezone currently shown on the calendar.

### Calendar view

- Week view, Monday to Sunday, with previous and next week buttons, a Today button, and the week number.
- A red line marks the current time.
- A timezone dropdown previews the calendar in another zone.

### Saving

- Clients, events, and sleep save to D1 through `PUT /api/shift-data` about 0.7 seconds after a change.
- Each save carries a version number. If another browser saved newer data, the Worker answers 409 and the page reloads the saved data. Nothing saves until the first load has finished, so an empty page cannot overwrite stored data.
- The size limit is 900,000 characters.

### Google Calendar sync

- Every active client's blocks from today (UTC) through the next 60 days are sent to `POST /api/calendar-sync`, and Apps Script creates, updates, or removes events to match.
- Event title format: `Client name (timezone) Rate Option`.
- Blocks marked Absent or Rest are left out, so their events are removed.
- Sync-created events carry private properties (`bacSync`, `bacKey`), so booking events are never touched.
- Each block event is marked Busy with a 1-hour popup reminder. These events also make the matching booking slots show as Taken.
- The page checks for changes every minute. A large first sync may take several rounds, since each Apps Script run stops after about 270 seconds.

### Activity log

For the owner's account, the page records login, logout, and every add, edit, move, rest, absent, present, and delete action. The Worker passes these to Apps Script, which appends them to the `tab2-shift-schedule` sheet tab.

## Public shift schedule

Open `book-a-call.html#shift-schedule`. It shows the same week calendar, view only:

- Only active clients appear.
- Every block reads "Busy" with its time range. Client names, reasons, and rest or absent marks are removed by the Worker before the data leaves the server.
- Events and sleep also show as busy time with no names.
- It has the same Today button, week navigation, and timezone preview.

## Cloudflare Worker

### Bindings and secrets

| Name | Type | Purpose |
|---|---|---|
| `DB` | D1 binding | Database |
| `BAC_TOKEN` | Secret | 32-character shared secret. Signs session tokens and authorizes calls between the Worker and Apps Script |
| `BOOK_A_CALL` | Secret | The Apps Script web app `/exec` URL |

### Constants to know

| Constant | Value |
|---|---|
| `ORIGIN` | `https://gladys-lacia.github.io` (the only allowed CORS origin) |
| `OWNER_USER` | `gladyslacia` |
| `SESSION_HOURS` | 12 |
| `SLOT_MIN`, `BUFFER_MIN` | 60, 30 |
| `MIN_NOTICE_H`, `MAX_AHEAD_DAYS` | 24, 3 |
| `BLOCK_START_H`, `BLOCK_LENGTH_H`, `BLOCK_DAYS` | 13, 13, Monday to Friday |

### Routes

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/booked` | None | Slot start times that are taken (D1 bookings plus calendar busy time, cached 60 seconds) |
| POST | `/api/book` | None | Validate and create a booking |
| GET | `/api/login-status` | None | Reports whether more than one user exists |
| POST | `/api/login` | None | Check credentials, return a session token |
| POST | `/api/log` | Session token | Write an activity log entry |
| GET | `/api/shift-data` | Session token | Load clients, events, sleep, and version |
| PUT | `/api/shift-data` | Session token | Save them with a version check |
| GET | `/api/shift-public` | None | Busy-only data for the public view |
| POST | `/api/calendar-sync` | Session token | Send time blocks to Google Calendar |
| POST | `/api/sync-credentials` | `BAC_TOKEN` in body | Called by Apps Script to update logins in D1 |

### D1 tables

Columns below come from the queries in the Worker. Keep `schema.sql` in the repo as the source of truth.

| Table | Columns |
|---|---|
| `bac-login-credentials` | `user_id`, `username`, `password_hash`, `updated_dt` |
| `bac-booked-appointments` | `id`, `first_name`, `last_name`, `email`, `country_code`, `whatsapp`, `whatsapp_url`, `goals`, `start_utc` (unique), `end_utc`, `chosen_text`, `created_dt`, `meet_link`, `event_id` |
| `bac-shift-data` | `owner`, `data`, `version`, `updated_dt` |

### Cron

The Worker's `scheduled` handler deletes rows in `bac-booked-appointments` older than 30 days. Add a cron trigger in Cloudflare, since the schedule is not set in the code.

## Google Apps Script

### Configuration (top of the file)

`WORKER_URL`, `OWNER_EMAIL`, `OWNER_USER`, the two sheet tab names, `SYNC_DELAY_MS` (30,000), and `EVENT_DESCRIPTION` (the text placed on booking events).

### Requirements

- Script property `BAC_TOKEN`, with the same value as the Worker secret.
- The Calendar API advanced service turned on (Services > Calendar API).
- Deployed as a Web App: Execute as "Me", access "Anyone". The `/exec` link goes into the Worker's `BOOK_A_CALL` secret.

### Web app actions (`doPost`)

Each request must carry the correct `BAC_TOKEN`.

| Action | What it does |
|---|---|
| `book` | Creates the calendar event with a Meet link and sends the confirmation email |
| `log` | Appends a row to `tab2-shift-schedule` (only for `gladyslacia`) |
| `syncBlocks` | Creates, updates, and removes block events to match what the page sends. Uses a script lock and a 270-second time budget |
| `busy` | Returns busy ranges from the owner's calendar using free/busy |

### `setup()`

Run once. It creates the two sheet tabs and headers, sets plain-text formats, locks the `user_id`, `updated_dt`, and `status` columns, installs the edit and change triggers, and sets the calendar color to `#4A0404`.

## Google Sheet

The sheet is bound to the script and has two tabs.

**`tab1-login-credentials`**: columns `user_id`, `username`, `password`, `updated_dt`, `status`.

- You type the username and password. The script fills in `user_id`, `updated_dt`, and `status`.
- About 30 seconds after the last edit, the script sends all rows to the Worker, which hashes the passwords into D1 and removes users who are no longer in the sheet.
- Status values: `Pending`, `Synced`, `Incomplete: enter a password`, or `Error: ...`.
- Deleting a row also triggers a sync, which removes that user from D1.

**`tab2-shift-schedule`**: columns `logged_dt`, `username`, `action`, `detail`. This is the activity log.

## Security

- **Keep secret values out of the repo.** `secrets-book-a-call-html.txt` should list names only. If real values were ever written in it or committed, rotate `BAC_TOKEN` in both Cloudflare and Apps Script, then redeploy the Apps Script web app to get a new `/exec` URL and update `BOOK_A_CALL`. Add the file to `.gitignore`.
- The sheet holds passwords in plain text, as the Worker comment says. Limit who can open the sheet.
- D1 stores only password hashes.
- Session tokens are HMAC-signed and expire after 12 hours.
- The Worker only accepts browser requests from the configured `ORIGIN`.
- Visitor booking details (names, email, WhatsApp number) are deleted from D1 after 30 days by the cron job. The Google Calendar event and sent email are not affected by that job.

## Setup

1. **D1**: create the database and the three tables from `schema.sql`.
2. **Apps Script**: open the script from the registry sheet, add the `BAC_TOKEN` script property, turn on the Calendar API service, and set `WORKER_URL` and `OWNER_EMAIL`.
3. **Worker**: deploy `book-a-call-worker-javascript.js`, bind the D1 database as `DB`, and add the `BAC_TOKEN` secret (same value as in Apps Script).
4. **Web app**: deploy the Apps Script as a Web App, then save its `/exec` URL as the Worker's `BOOK_A_CALL` secret.
5. **Cron**: add a cron trigger to the Worker for the 30-day cleanup.
6. **Apps Script again**: run `setup()` once and approve the permissions.
7. **Login**: in `tab1-login-credentials`, enter the username `gladyslacia` and a password. Wait for the status to read `Synced`.
8. **Frontend**: upload the HTML, then the CSS and JS under `./assets/assets-scheduler/`, and the favicon under `./assets/`. Make sure `API` in `book-a-call.js` matches your Worker URL.
9. **Test**: book a slot, check the calendar event and email, log in at `#shift`, add a client, and confirm blocks appear on Google Calendar.

## Changing the rules

| To change | Edit |
|---|---|
| Hours when calls can be booked | `BLOCK_START_H`, `BLOCK_LENGTH_H`, `BLOCK_DAYS` in both the Worker and `book-a-call.js` |
| Slot length, buffer, notice, days ahead | `SLOT_MIN`, `BUFFER_MIN`, `MIN_NOTICE_H`, `MAX_AHEAD_DAYS` in both the Worker and `book-a-call.js` |
| Slots per day | `MAX_PER_DAY` in `book-a-call.js` |
| Allowed country codes and digit counts | `DIGITS` in both the Worker and `book-a-call.js`, plus the `<select>` in the HTML |
| Goal options | `GOALS` in the Worker and the checkboxes in the HTML |
| Timezones | `ZONES` (it appears twice in `book-a-call.js`) |
| Shift intervals | `SHIFTS` in `book-a-call.js` |
| Rates and weekly caps | `RATES` and `RATE_CAP` in `book-a-call.js` |
| Daily hours limit | `MAX_HOURS` in `book-a-call.js` |
| Sleep limit | `SLEEP_MAX` in `book-a-call.js` |
| Calendar sync window | `CAL_DAYS` in `book-a-call.js` |
| Event description text | `EVENT_DESCRIPTION` in the Apps Script, and the description paragraph in the HTML |
| Session length | `SESSION_HOURS` in the Worker |

The availability constants exist in two places on purpose. The page uses them to draw slots, and the Worker uses them to reject anything the page should not have offered. Change both together.

## Known notes

- Some comments in `book-a-call.js` still say "MOCK" (for example, a mock login and a browser-detected timezone). The code now logs in through the Worker, so those comments are out of date. The timezone is still detected from the browser.
- The `Rest` and `Absent` marks and moved blocks are stored inside the client records in D1. Public viewers only get busy time.
- The calendar event title and email text for bookings are set in `book_()` in the Apps Script.
