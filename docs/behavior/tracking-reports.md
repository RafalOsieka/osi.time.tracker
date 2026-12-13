# tracking-reports

## Purpose

Give the authenticated user a monthly timesheet that reconciles local logged hours with live remote tracker hours, split into app-exported versus logged-directly, so a consultant can see what actually landed on each tracker for a month. Reports are reached from the sidebar Reports group; there is no `/reports` hub.

## Requirements

### Requirement: No reports hub at `/reports`

The application SHALL NOT expose a reports hub page at `/reports`. There SHALL be no redirect from `/reports` to `/reports/monthly`. An authenticated request for `/reports` SHALL be a not-found response (HTTP 404), not a hub, placeholder, or monthly timesheet. Unauthenticated requests remain subject to the private-by-default guard.

#### Scenario: Authenticated `/reports` is not found

- **WHEN** an authenticated user requests `/reports`
- **THEN** the application SHALL respond with 404 and SHALL NOT render a reports hub or the monthly timesheet

#### Scenario: Unauthenticated `/reports` is still gated

- **WHEN** an unauthenticated visitor requests `/reports`
- **THEN** the global guard SHALL redirect to `/login` with that path as the redirect target before any protected markup is sent

### Requirement: Monthly timesheet month selection

The application SHALL expose a private `/reports/monthly` page for one calendar month. The selected month SHALL default to the current month in the user's timezone (`workspace-settings`). The page SHALL offer previous-month and next-month controls and SHALL keep the selection in the `month=YYYY-MM` query string. Changing the month SHALL reload the timesheet for that month.

#### Scenario: Default is the current month

- **WHEN** an authenticated user opens `/reports/monthly` with no `month` query
- **THEN** the page SHALL show the current calendar month in the effective timezone and SHALL write `month=YYYY-MM` for that month into the URL

#### Scenario: Explicit month is honored

- **WHEN** the user opens `/reports/monthly?month=2026-03`
- **THEN** the page SHALL show March 2026

#### Scenario: Previous and next change the month

- **WHEN** the user activates next month while viewing `2026-08`
- **THEN** the application SHALL navigate to `month=2026-09` and show September 2026

#### Scenario: Invalid month is rejected

- **WHEN** the query is `month=2026-13`, `month=13`, or another non-`YYYY-MM` calendar month
- **THEN** the API SHALL reject the request with status 422 and a `{ messageKey, params }` body, and the page SHALL show a translated error, without a retry action, rather than an empty fake month

#### Scenario: A failed load offers a retry

- **WHEN** the monthly report request fails
- **THEN** the page SHALL show the translated reason with a retry action that requests the month again

#### Scenario: Unauthenticated access is redirected

- **WHEN** an unauthenticated visitor requests `/reports/monthly`
- **THEN** the global guard SHALL redirect to `/login` with that path as the redirect target before any protected markup is sent

### Requirement: Monthly table columns, days, and totals

The monthly timesheet SHALL be a table with a Local column (OSI hours, captioned "Tracked time") and, for **every active** tracker the user owns, a group of Exported, Direct and Total columns, shown even when empty; soft-deleted trackers SHALL NOT appear. It SHALL list only days of the month with Local, Exported or Direct hours above zero, plus a totals row summing the visible days per column. Day rows SHALL NOT link to the Timer View or Remote Sync.

#### Scenario: Active tracker with no hours still has columns

- **WHEN** the user owns two active trackers and only one has remote hours in the month
- **THEN** both tracker groups SHALL be shown, the unused tracker's day cells SHALL show the zero dash ("Flagged and zero duration styling"), and its totals-row cells SHALL display `0:00`

#### Scenario: Empty days are omitted

- **WHEN** August has local or remote hours only on the 3rd and the 12th
- **THEN** the table SHALL contain those two day rows plus the totals row and SHALL NOT list the other days of August

#### Scenario: Empty month

- **WHEN** the selected month has no local hours, no matching exports that appear on a remote, and no remote hours
- **THEN** the page SHALL show a translated empty state and SHALL NOT render a table of blank days

#### Scenario: Soft-deleted tracker is omitted

- **WHEN** the user has a soft-deleted tracker with historical exports
- **THEN** that tracker SHALL NOT appear as a column group

### Requirement: The timesheet scrolls inside its card below the sm breakpoint

From the `sm` breakpoint the timesheet table SHALL fit its card. Below it each column SHALL take its content's width, and a table wider than its card SHALL scroll sideways inside the card, never the page, with Date and Tracked time pinned at its start edge and the other columns passing under them. Each tracker group's name SHALL sit at the start of its group, so the next group's name shows at the card's edge, and while the table scrolls it SHALL stay 8 px after the pinned columns as long as any of its group's columns is in view, then leave with its group.

#### Scenario: Two trackers on a narrow page

- **WHEN** the user has two active trackers and the page is narrower than the `sm` breakpoint
- **THEN** the table SHALL scroll sideways inside its card, the page SHALL NOT, and each day's date and tracked time SHALL stay in view while the tracker columns scroll

#### Scenario: A group's name stays while its columns scroll

- **WHEN**, below the `sm` breakpoint, the user scrolls the table until the first tracker group's Exported column has passed under the pinned columns but its Direct column is still in view
- **THEN** the first group's name SHALL still show, 8 px after the pinned Tracked time column, and once its last column has passed under them, its name SHALL be gone with it

#### Scenario: A table that fits does not scroll

- **WHEN** the page is narrower than the `sm` breakpoint and the table's columns fit its card
- **THEN** the table SHALL NOT scroll

### Requirement: Combined remote-hours summary

The timesheet SHALL show a month-level Remote summary, the sum of all fetched remote log durations across active trackers without an Exported/Direct split, in `H:MM`, beside a Local summary captioned "Tracked time". A failed fetch SHALL NOT count as `0:00`: if every tracker fails, the summary SHALL show the failure state; if some succeed, it SHALL show their sum marked incomplete by color plus tooltip, not color alone.

#### Scenario: Remote summary is all tracker hours combined

- **WHEN** two trackers have 1:00 Exported and 2:00 Direct in the month
- **THEN** the Remote summary SHALL display `3:00`

#### Scenario: Failed fetches are not silent zeros

- **WHEN** one tracker range fetch fails and another returns 2:00
- **THEN** the Remote summary SHALL display `2:00` with an incomplete-total cue and SHALL NOT display `0:00` as if the failed tracker had no hours

### Requirement: Server aggregation of local hours and export records

`GET /api/reports/monthly?month=YYYY-MM` SHALL return, for the user: the resolved month; the timezone used for days; per-day Local totals (`stoppedAt − startedAt`) of stopped entries, each counted wholly on the local day of its `startedAt` as in the Timer View, running time entries excluded; the active trackers (id, name); and the month's finalized exports (at least `localDate`, `remoteLogId`, `exportDurationSeconds`). It follows `core-api-conventions`.

#### Scenario: Stopped entries bucket by startedAt local day

- **WHEN** the user has a stopped entry starting 2026-08-03 22:00 in their timezone and stopping the next calendar day
- **THEN** the full duration SHALL appear in Local for 2026-08-03 and SHALL NOT appear on 2026-08-04

#### Scenario: Running timer is excluded

- **WHEN** the user has a running time entry during the selected month
- **THEN** that entry SHALL NOT contribute to any Local day total

#### Scenario: Foreign user data is excluded

- **WHEN** another user has time entries or exports in the same month
- **THEN** the response SHALL NOT include those rows

#### Scenario: Missing month defaults on the server

- **WHEN** `GET /api/reports/monthly` is called without `month`
- **THEN** the server SHALL use the current month in the user's timezone and return that month in the payload

### Requirement: Live remote hours split into Exported and Direct

After the monthly data loads, the client SHALL fetch date-range logs once per active tracker. Exported hours SHALL be fetched logs whose tracker-scoped identity matches a finalized export record; Direct hours, those without. Matching a remote log SHALL move it from Direct to Exported on refresh; deleting the export record after a confirmed remote deletion SHALL drop the log from the totals and the Exported set. A failed fetch SHALL show as unavailable, never as zero.

#### Scenario: Export id counts as Exported

- **WHEN** a fetched log's tracker and remote log ID match a finalized export record
- **THEN** its duration SHALL count as Exported and not Direct

#### Scenario: Unrecognized remote log is Direct

- **WHEN** a fetched log has no matching tracker-scoped export record
- **THEN** its duration SHALL count as Direct

#### Scenario: Matched remote log is reclassified

- **WHEN** an Unmatched remote log is matched and the report refreshes
- **THEN** that entry SHALL move from Direct to Exported without changing the remote total

#### Scenario: One range fetch per tracker

- **WHEN** the report loads for a month with active trackers
- **THEN** the client SHALL perform at most one date-range log fetch per tracker

#### Scenario: Remote-only day appears

- **WHEN** a tracker has Exported or Direct hours on a day with no local hours
- **THEN** that day SHALL appear in the report

#### Scenario: Fetch failure is not zero

- **WHEN** a tracker range fetch fails or this browser has no API key for the tracker
- **THEN** its report group SHALL show an unavailable state rather than zero hours

### Requirement: Attention indicators

After successful fetches the table SHALL flag the duration itself, not via a status column or icon, when: a tracker has Direct hours > 0 (that Direct duration); Local > 0 while every fetched tracker has Exported + Direct = 0, or there are no trackers (the Local duration); Local = 0 while a tracker has Exported but no Direct hours (that Exported duration). A failed fetch SHALL mark that tracker's cells unknown, not unexported. A Local vs Exported difference caused only by export rounding SHALL NOT flag a cell.

#### Scenario: Direct hours flag that duration

- **WHEN** a tracker has Direct hours on a day
- **THEN** that Direct duration SHALL be flagged in the neutral look, with the tooltip "Remote logs not matched to a task’s day."

#### Scenario: Unexported local flags the Local duration

- **WHEN** Local is 8:00, every tracker range fetch succeeded, and every tracker Exported and Direct are 0:00
- **THEN** the Local duration SHALL be flagged in the warning look, with a tooltip stating that nothing from that day reached a tracker

#### Scenario: Fetch failure is not treated as unexported

- **WHEN** Local is 8:00 and one tracker range fetch failed
- **THEN** the page SHALL show the fetch-failure state for that tracker and SHALL NOT claim the day is unexported solely because remote totals are unknown

#### Scenario: Rounding-only difference is info

- **WHEN** Local is 7:50 and Exported is 8:00 with Direct 0:00 and no fetch failures
- **THEN** the day SHALL NOT be marked as needing attention; a tooltip MAY mention the two durations as information

### Requirement: Flagged and zero duration styling

A flagged duration SHALL carry a dotted underline, a cue besides color (`ui-accessibility`), and explain its reason: with a fine pointer in a themed tooltip on hover and keyboard focus, under a coarse pointer in a popover that a tap anywhere in its cell opens ("Reading a flag by touch"). A Direct flag SHALL use the neutral look (body color and weight); every other flag, the warning look (warning-colored **semibold**). An unflagged zero SHALL read as a muted "–" in a day row, exposed to screen readers as `0:00`, and as a dimmed `0:00` in the totals row. The table SHALL NOT have an attention column.

#### Scenario: Zero durations recede

- **WHEN** a day row's cell is zero and is not flagged
- **THEN** it SHALL show a muted "–", at least 4.5:1 against its background, whose text for screen readers is `0:00`, and SHALL NOT use warning styling

#### Scenario: Totals row keeps its zeros

- **WHEN** a totals-row cell is zero
- **THEN** it SHALL display a dimmed `0:00`, not a dash

#### Scenario: Flagged durations have a non-color cue

- **WHEN** a cell is flagged
- **THEN** its duration SHALL carry a dotted underline in either look, and its reason SHALL be available from its tooltip on hover and keyboard focus with a fine pointer, or from its popover on a tap under a coarse pointer

#### Scenario: Direct hours are flagged without alarm

- **WHEN** a Direct cell is flagged
- **THEN** it SHALL keep the body color and weight with the dotted underline, while a flagged Local cell SHALL be warning-colored and semibold

### Requirement: Reading a flag by touch

Under a coarse pointer a tap on a flagged duration, or anywhere in its cell, SHALL open a popover under the duration, from the `sm` breakpoint starting 12 px before it so the Date column stays readable, below `sm` across the page within its 16 px gutters, closed by a tap outside ("Explanations open on tap under a coarse pointer" in `ui-accessibility`). It SHALL be titled with the flag's name, the reason under it: "Direct" and "No time in any tracker", as the legend names them, "Only in the tracker" for Exported hours without Local ones, and "Tracker did not answer" for a failed fetch's cell. The fine pointer's tooltip SHALL give the reason only.

#### Scenario: A flagged Local duration by touch

- **WHEN**, from the `sm` breakpoint under a coarse pointer, the user taps a day's flagged Local cell anywhere around its duration
- **THEN** a popover under the duration, starting 12 px before it, SHALL show the title "No time in any tracker" and under it "Nothing from this day reached a tracker.", the duration SHALL look pressed while it is open, and a tap outside SHALL close it

#### Scenario: A flag by touch below the sm breakpoint

- **WHEN**, below the `sm` breakpoint under a coarse pointer, the user taps a flagged duration
- **THEN** its popover SHALL open under the duration, 16 px from both edges of the screen

#### Scenario: A flagged Direct duration by touch

- **WHEN**, under a coarse pointer, the user taps a flagged Direct duration
- **THEN** its popover SHALL show the title "Direct" and under it the reason "Remote logs not matched to a task’s day."

#### Scenario: A flag's popover ends on the table's lines

- **WHEN**, under a coarse pointer, a flagged value's popover would end partway through a day row, or partway across a cell of the rows it covers
- **THEN** it SHALL grow to the divider that closes that row, by at most one row, and to that cell's end edge, by at most one column and never past the table's frame or the page's gutter, its title and reason centred in the grown box; a legend sample's popover SHALL keep its own size

#### Scenario: The tooltip has no title

- **WHEN**, with a fine pointer, the user hovers a flagged duration
- **THEN** its tooltip SHALL give the reason without the flag's name

### Requirement: Report durations use unpadded `H:MM`

All durations on the monthly timesheet SHALL be displayed as unpadded `H:MM` (examples: `0:00`, `8:00`, `10:05`), with seconds floored to minutes. It is the format of every displayed duration in the app (the Timer View, Remote Sync, the Dashboard); only the running time entry's live elapsed time adds seconds (`tracking-timer-widget`, `tracking-timer-view`).

#### Scenario: Hours are unpadded

- **WHEN** a cell total is 8 hours
- **THEN** the cell SHALL display `8:00` and SHALL NOT display `08:00` or `08:00:00`

#### Scenario: Seconds are floored

- **WHEN** a total is 7 hours, 50 minutes, and 59 seconds
- **THEN** the cell SHALL display `7:50`

### Requirement: Reports i18n and page chrome

All user-visible reports copy SHALL come from the `en` and `pl` catalogs in parity. The monthly page SHALL use the shared authenticated page header pattern (title plus month controls). Flagged durations (so their tooltips open) and month controls SHALL be keyboard operable with visible focus and accessible names.

#### Scenario: Polish catalog covers new strings

- **WHEN** the UI locale is `pl`
- **THEN** month picker, table headers, empty state, errors, and attention tooltips SHALL render Polish strings with no raw English keys

#### Scenario: Month controls are keyboard operable

- **WHEN** a keyboard user tabs to previous/next month
- **THEN** both controls SHALL be reachable, show visible focus, and change the month on activation

### Requirement: Timesheet legend explains flagged values

Under the monthly timesheet a legend SHALL explain the flags at a glance: what a warning-look value and a flagged Direct value usually mean, each keyed by a format sample (`h:mm`, `g:mm` in Polish) in that flag's look, and how to reveal each value's own reason for the pointer in use. Below the `sm` breakpoint each explanation SHALL take a line of its own, and under a coarse pointer a table wider than its card SHALL add that it scrolls. Each sample SHALL be focusable and explain itself as the values it stands for do. The legend SHALL NOT redefine the columns and SHALL be translated.

#### Scenario: Legend under the timesheet

- **WHEN** the monthly timesheet is shown with a fine pointer
- **THEN** a legend under it SHALL say that a warning-look value means no time in any tracker for that day, that a flagged Direct value means remote logs not matched to a task’s day, the same words as that value's own reason, and "Hover an underlined value, or move to it with Tab, to see why."

#### Scenario: Legend under a coarse pointer

- **WHEN** the monthly timesheet is shown under a coarse pointer
- **THEN** the legend's line on revealing a reason SHALL read "Tap an underlined value to see why." instead

#### Scenario: Legend of a table that scrolls

- **WHEN** below the `sm` breakpoint, under a coarse pointer, the table is wider than its card
- **THEN** the legend SHALL end with "Swipe the table to see every tracker.", a line it SHALL NOT show when the table fits its card

#### Scenario: Legend samples explain themselves

- **WHEN** the user hovers or focuses the warning-look sample, or taps it under a coarse pointer
- **THEN** it SHALL give the reason a day without time in any tracker gives in the table, and the Direct sample the reason of a flagged Direct value, each titled under a coarse pointer as those values are ("No time in any tracker", "Direct")

#### Scenario: Legend keys look like the flag

- **WHEN** the legend is shown
- **THEN** each explanation SHALL be keyed by the `h:mm` sample, never a figure that could pass for table data, in the warning or the neutral flag's look, followed by plain text
