# remote-sync-review

## Purpose

The per-day Remote Sync page as a review surface: every task of the day with its state and reason, tracked and export durations, activity and export comment, in a compact expandable list with details, day navigation, reconciling day summaries, and its accessibility. The export pipeline behind Export is in `remote-sync-export`.

## Requirements

### Requirement: Per-day Remote Sync page lists all of the day's tasks

The application SHALL provide a private Remote Sync page for one day, reached from each Timer-view day header, listing **every** task with entries that day plus a "(no task)" bucket when untitled entries exist, so its total matches the Timer view's day total. The day boundary SHALL follow the user's timezone exactly as in the Timer view. Export actions SHALL appear only for eligible linked tasks.

#### Scenario: Open the Remote Sync page for a day

- **WHEN** an authenticated user activates the Remote Sync action on a Timer-view day
- **THEN** the application SHALL navigate to the Remote Sync page for that date and list every Task with entries on that day, including a read-only "(no task)" bucket when untitled entries exist

#### Scenario: Day with no entries

- **WHEN** the user opens the Remote Sync page for a day with no time entries
- **THEN** the page SHALL render a translated empty state and no task rows

#### Scenario: Cross-midnight entries follow the timezone day rule

- **WHEN** an entry starts near midnight in the user's timezone
- **THEN** it SHALL be attributed to the same day the Timer view attributes it to

#### Scenario: Unauthenticated access is redirected

- **WHEN** an unauthenticated visitor requests the Remote Sync page
- **THEN** the global guard SHALL redirect to `/login` with the page as the redirect target before any protected markup is sent

### Requirement: Explicit per-row state with stated reason

Each task row SHALL have exactly one state: **Sent** with a finalized export for the date; **needs attention** for an Unverified Export or a remote log whose export was not saved ("A lost Export result leaves an Unverified Export" in `remote-sync-export`); **read-only with a translated reason** when there is no project, no tracker, a missing or soft-deleted tracker, an unsupported system type, a Remote issue in another Tracker than the Project's, or no activity in a successful fetch; **read-only but linkable** with a usable tracker but no linked issue; **temporarily unavailable**, retryable, when required remote data failed to load; else **Ready**. The "(no task)" bucket SHALL always be read-only.

#### Scenario: An Unverified Export needs attention

- **WHEN** a row's last Export result was lost in this browser
- **THEN** its state SHALL be "Needs attention" with the reason, and a line under the row, shown while the row is collapsed too, SHALL repeat the reason with the Export again action; the row keeps its editors, so the user sees what Export again sends

#### Scenario: An unsaved export needs attention

- **WHEN** a row's remote log is known but its export could not be saved
- **THEN** its state SHALL be "Needs attention" with the reason naming the remote log, without editors, and the line under the row SHALL offer Retry

#### Scenario: Task without a Project is read-only

- **WHEN** a listed Task has no Project
- **THEN** its row SHALL be read-only and display a translated reason indicating the missing Project

#### Scenario: Project without a tracker is read-only

- **WHEN** a listed Task's Project has no tracker (`trackerId` null)
- **THEN** its row SHALL be read-only and display a translated reason indicating the missing tracker

#### Scenario: Soft-deleted or missing tracker is read-only

- **WHEN** a listed Task's Project points at a missing or soft-deleted tracker
- **THEN** its row SHALL be read-only and display a translated reason indicating the missing tracker

#### Scenario: Unsupported system type is read-only

- **WHEN** a listed Task's tracker has a system type without an implemented adapter
- **THEN** its row SHALL be read-only and display a translated reason indicating the system is not supported yet

#### Scenario: Task linked in another Tracker is read-only

- **WHEN** a listed Task is linked to a Remote issue in another Tracker than its Project's, such as after the Project's Tracker changed
- **THEN** its row SHALL be read-only, SHALL NOT show that issue or load anything for it, SHALL display a translated reason asking to link it again in the Project's Tracker, and SHALL be counted among the Tasks left out of the export

#### Scenario: Short reason fills the issue cell

- **WHEN** a row is read-only for a missing Project or tracker, an unsupported system, or an issue in another Tracker
- **THEN** its issue cell SHALL show a short translated reason (for example "Local project") instead of an empty value

#### Scenario: Unlinked task is read-only but linkable

- **WHEN** a listed Task resolves to a usable tracker but has no remote issue reference
- **THEN** its row SHALL be read-only for export controls while exposing an inline link action

#### Scenario: Fully eligible task is manageable

- **WHEN** a listed Task is linked, has no finalized export for that date, and all required remote data loaded successfully with at least one activity
- **THEN** its row SHALL be Ready (manageable) and expose in-place export comment, duration, and activity controls

#### Scenario: Any finalized export makes the row Sent

- **WHEN** a listed Task has at least one finalized export for the requested local date
- **THEN** its row SHALL be Sent, SHALL NOT expose export editors, and SHALL NOT be included in Export even if later local entries exist that day

### Requirement: Original and editable rounded durations

Each collapsed task row SHALL show **tracked** (the sum of the task's completed entries that day) and the **export duration** in their own columns at every list width, never only in the expanded region, with their signed **delta** in a tooltip and as accessible text, not as a third visible value. Durations SHALL read as unpadded `H:MM` (`tracking-reports`); a Ready row's export duration shows `:SS` only when it has leftover seconds (`ui-shared-components`). Sent rows SHALL show them as text, the export duration being the last finalized export duration. A row outside the export SHALL show a muted "–" as its export duration, named "Not included in the export", with no delta, except as "Export duration stays readable while activities fail" says.

#### Scenario: Sent row shows exported duration

- **WHEN** a task has a finalized export record and additional local entries that day
- **THEN** tracked SHALL include the later local time, the export duration SHALL remain the last exported duration, and neither value SHALL be editable

#### Scenario: A row outside the export has no export duration

- **WHEN** a row is read-only, unlinked or not exportable
- **THEN** its tracked time SHALL show as text, its export duration SHALL be a muted "–" whose tooltip and visually hidden text say "Not included in the export", and no delta SHALL be offered

#### Scenario: Cluster stays on the collapsed row

- **WHEN** the user reviews the day without expanding a row
- **THEN** tracked and export duration SHALL be visible on that row and the signed delta SHALL be available from the export duration tooltip

### Requirement: Export duration stays readable while activities fail

A row whose activities failed to load SHALL still show its export duration, its local time after the Rounding rule, as read-only text with its delta, since that value does not depend on the tracker. A zero export duration, and the rows that cannot be exported, SHALL keep the muted "–".

#### Scenario: Export duration in an outage

- **WHEN** a row's activities failed to load and its tracked time after the Rounding rule is above zero
- **THEN** its export duration SHALL show as read-only text, with its delta in the tooltip, while rows that cannot be exported, such as a local Project's or an unlinked one's, keep the muted "–"

### Requirement: Editable export duration

On a Ready row, the export duration SHALL be editable in place, pre-filled by applying the project's active tracker's rounding rule once to the tracked total, and recomputed when the day's entries change unless overridden. An override SHALL stay until explicitly reset (Escape while editing, or a reset the active field offers). Input that cannot be normalized SHALL revert. An export duration of `0` SHALL exclude the task from Export. Values SHALL stay page state until a successful export finalizes.

#### Scenario: Rounded default is computed from the day's entries

- **WHEN** a Ready task's completed entries (the whole day, with no per-entry picking) sum to 50 minutes under an `up_15m` rule
- **THEN** the editable export duration SHALL default to 60 minutes while tracked remains 50 minutes and the signed delta SHALL be available from the duration cluster tooltip

#### Scenario: Exact multiple is unchanged

- **WHEN** the tracked total is an exact multiple of the rounding increment
- **THEN** the default export duration SHALL equal the tracked total

#### Scenario: Changed entries recompute a non-overridden default

- **WHEN** the day's completed entries for a Ready task change before the user overrides the export duration
- **THEN** the application SHALL recompute the rounded default once from the new tracked total

#### Scenario: Entry changes do not replace an override

- **WHEN** the user has overridden the export duration
- **THEN** the application SHALL retain the override until the user explicitly resets it; absence of per-entry selection SHALL NOT clear the override

#### Scenario: Invalid duration input reverts

- **WHEN** the user enters a value that cannot be normalized to a valid duration
- **THEN** the field SHALL revert to the previous value without emitting a change

#### Scenario: Zero export duration excludes the task

- **WHEN** a Ready row's export duration is `0`
- **THEN** the task SHALL be excluded from Export and SHALL NOT be sent

### Requirement: Required remote fields with fetched options and pre-fill

For each otherwise manageable row the page SHALL fetch activities once per activity scope (`remote-adapter-contract`), shared by its rows, in a labelled select preselecting the task's last finalized activity when listed, else none, never a tracker default; selections stay page state. A successful empty answer SHALL make those rows read-only, saying no activity is available and nothing will be pushed. A failure SHALL give only those rows an accessible retryable error; retry refetches the scope once for all.

#### Scenario: Activities are fetched and selectable

- **WHEN** the page loads with otherwise manageable rows whose configuration has a registered adapter
- **THEN** each row SHALL offer the activities fetched for its resolved activity scope

#### Scenario: Rows sharing a scope reuse one fetch

- **WHEN** multiple rows resolve to the same activity scope (for example five Redmine tasks on one tracker)
- **THEN** the adapter SHALL fetch activities once and every such row SHALL reuse the result

#### Scenario: Per-issue scopes are still fetched per issue

- **WHEN** rows resolve to distinct activity scopes (for example OpenProject work packages)
- **THEN** each scope SHALL be fetched once and no row SHALL show another scope's options

#### Scenario: Previously used activity takes precedence

- **WHEN** the export record provides a valid most-recent activity that matches a fetched option
- **THEN** the previously used activity SHALL be selected

#### Scenario: No pre-fill from tracker defaults

- **WHEN** no valid previously used activity exists
- **THEN** the activity control SHALL remain unselected and SHALL NOT be pre-filled from tracker-level required-field defaults

#### Scenario: No matching pre-fill leaves the control unselected

- **WHEN** no valid previously used activity exists or it does not match a fetched option
- **THEN** the activity control SHALL remain unselected without an error

#### Scenario: Successful empty response prevents export

- **WHEN** the scope-scoped fetch succeeds with no activities
- **THEN** affected rows SHALL be read-only with a stated reason that no activity is available and their time will not be pushed to the remote system

#### Scenario: Options fetch fails and can be retried

- **WHEN** an activities request fails because of credentials, CORS, or network conditions
- **THEN** affected rows SHALL be retryable, from their own retry action or from the page alert's one Retry when it covers the failure ("The page alert covers a row's failed activities"), and SHALL NOT be classified as having no activities

#### Scenario: Retrying a shared scope updates all its rows

- **WHEN** the user retries a failed activity fetch from one row whose scope is shared
- **THEN** one request SHALL be made and every row sharing that scope SHALL leave the error state together

#### Scenario: The activity menu is keyboard ready

- **WHEN**, with a fine pointer, the user opens a row's activity select by click or keyboard
- **THEN** the chosen activity, else the first, SHALL be the visibly active option, Enter SHALL pick it and the arrow keys SHALL move it

#### Scenario: The activity menu opens with no option highlighted on touch

- **WHEN**, under a coarse pointer, the user taps a row's activity select
- **THEN** its list SHALL open with no option highlighted, a tap on an option SHALL pick it, and the arrow keys SHALL still reach the options

### Requirement: Remote Sync page accessibility and i18n

The page SHALL meet WCAG 2.1 AA: row states and reasons in text, never color alone, warnings pairing an icon with text; labelled duration and field controls; option loading and errors announced in live regions; everything keyboard operable, with expansion controls exposing their state; day summaries and duration clusters as labelled text. All strings SHALL come from the catalogs with `en`/`pl` parity.

#### Scenario: States are announced as text

- **WHEN** a row is read-only for any reason
- **THEN** the reason SHALL be available as translated text to assistive technologies, not conveyed by styling alone

#### Scenario: Keyboard-only review

- **WHEN** a keyboard user tabs through the page
- **THEN** the compact day switcher, export action, row expansion controls, in-place export duration fields, activity selects, export comment fields, and inline link actions SHALL all be reachable and operable without a pointer

#### Scenario: Expansion state is programmatically exposed

- **WHEN** assistive technology inspects a task row's expansion control
- **THEN** the control SHALL expose whether the row is expanded or collapsed and which region it controls

### Requirement: Remote Sync test hooks and absent controls

Stable `data-testid` hooks SHALL exist for rows, state indicators, durations, field controls, expansion controls, the actions cell, day summaries, day navigation, the Export action and detail rows. The page SHALL have no include checkbox, per-entry selection, rounding-suggestion action, day-level bulk action or separate Today and Pick date actions, nor hooks for them.

#### Scenario: Removed controls are absent

- **WHEN** the Remote Sync page is rendered
- **THEN** include checkboxes, per-entry selection, rounding-suggestion actions, and their test hooks SHALL NOT be present

### Requirement: Day review is a compact expandable list

The day's tasks SHALL be one column-aligned expandable list (`ui-shared-components`) with the columns expansion, state, export comment (editable on Ready rows), issue reference or link control, activity (a select on Ready rows), tracked, export duration and actions. Rows start collapsed and expand singly without changing values. Ready, Sent, blocked and untitled rows share one list, told apart by their state and active controls.

#### Scenario: Day opens with all rows collapsed

- **WHEN** the user opens the Remote Sync page for a day with several tasks
- **THEN** each task SHALL be one collapsed row showing state, title, issue, activity, tracked, export duration, and an empty actions cell

#### Scenario: Rows are ordered by tracked time

- **WHEN** the day has several tasks
- **THEN** the task rows SHALL be ordered by tracked time, longest first, then by Task name and then by Task id, the same order on every request and server locale

#### Scenario: Issue cell names the destination Tracker

- **WHEN** a row has a linked issue
- **THEN** its issue cell SHALL show the Tracker's name as secondary text under the issue, so two Trackers of the same type can be told apart

#### Scenario: Ready export values read as editable at rest

- **WHEN** a Ready row is shown
- **THEN** its export comment, activity select and export duration SHALL each read as a quiet row field with a hairline edge without focus ("Fields inside table rows are quiet at rest" in `ui-shared-components`), lined up down the list, with an unchosen activity shown as a placeholder

#### Scenario: Expanding a row reveals its detail

- **WHEN** the user activates the expansion control of a task row
- **THEN** that row SHALL reveal its expanded detail rows while other rows remain collapsed and the collapsed durations SHALL stay unchanged

#### Scenario: Collapsing a row preserves review state

- **WHEN** the user collapses a row after changing its export duration or activity
- **THEN** those values SHALL be retained and SHALL still be reflected in the collapsed row

#### Scenario: Blocked rows are grouped and still legible

- **WHEN** the day contains Sent or read-only rows
- **THEN** those rows SHALL remain in the same list as Ready rows, distinguished by state and non-editable controls, and SHALL show their tracked and export durations without being expanded, their reason available from the state indicator

#### Scenario: Untitled bucket is a non-selectable row

- **WHEN** untitled entries exist on the day
- **THEN** the list SHALL contain a row for them that contributes to the day total and offers no title, duration, activity, or export control

#### Scenario: Only Ready rows expose export editors

- **WHEN** a Sent or not-exportable row is collapsed
- **THEN** export comment, activity, and export duration SHALL NOT be editable

### Requirement: On-page day navigation

The header SHALL hold a stable translated title and a compact day switcher — previous and next day around the localized date, which opens the shared calendar grid (`ui-shared-components`) in a popover, showing the displayed day's month with that day selected — followed by Export. Picking a day SHALL navigate and close the popover; picking the displayed day SHALL only close it. Controls SHALL be labelled and keyboard operable, the grid navigable with arrows and confirmed with Enter or Space.

#### Scenario: Header presents the compact day switcher and primary action

- **WHEN** the user opens the Remote Sync page
- **THEN** the header SHALL show the stable page title, previous-day action, the date label in the Timer view's day-heading form (full weekday, day and month name, with the year only outside the current year, `core-i18n`), next-day action, and Export action, without a date in the title

#### Scenario: Jump to an arbitrary date

- **WHEN** the user activates the date label and picks a date in the calendar grid
- **THEN** the popover SHALL close and the page SHALL navigate to that date, including dates with no time entries

#### Scenario: Calendar opens on the displayed day

- **WHEN** the user activates the date label while viewing `2026-09-07`
- **THEN** the calendar SHALL show September 2026 with the 7th selected, and picking the 7th again SHALL close the popover without navigating or reloading

#### Scenario: Calendar is keyboard operable

- **WHEN** a keyboard user opens the calendar from the date label
- **THEN** focus SHALL move into the grid, arrow keys SHALL move between days (crossing month boundaries), Enter SHALL navigate to the focused day, and Escape SHALL close the popover without navigating

#### Scenario: Date label remains usable in narrow layouts

- **WHEN** the page is viewed at a supported narrow viewport
- **THEN** the date label SHALL shorten to an abbreviated weekday and month, and it and the adjacent navigation and Export controls SHALL remain legible and operable

### Requirement: Navigating to another day

Navigating SHALL change the page's date route, recompute the day boundary in the user's timezone and reload the day review for the new date. Unfinalized review state belongs to the day being left and SHALL NOT carry over. A date without entries SHALL show the translated empty state.

#### Scenario: Move to the previous day

- **WHEN** the user activates the previous-day action
- **THEN** the page SHALL navigate to the preceding date and display that day's review

#### Scenario: Empty day after navigation

- **WHEN** navigation lands on a date with no time entries
- **THEN** the page SHALL render the translated empty state and no task rows

#### Scenario: Review state does not carry over

- **WHEN** the user has overridden an export duration and then navigates to another day
- **THEN** the new day's rows SHALL be derived from their own data with default selections and no inherited override

### Requirement: Remote log context includes the log comment

Each displayed remote log SHALL render its comment alongside its duration, activity and identifier. When a log has no comment, the row SHALL render a translated placeholder rather than an empty value. Long comments SHALL remain fully accessible, e.g. by truncating the visible text while exposing the full value to assistive technologies and on hover or focus. Remote logs SHALL remain informational only and SHALL NOT be editable from this page.

#### Scenario: Log with a comment shows it

- **WHEN** a fetched remote log has a comment
- **THEN** the log line SHALL display that comment together with its duration, activity and identifier

#### Scenario: Log without a comment shows a placeholder

- **WHEN** a fetched remote log has no comment
- **THEN** the log line SHALL display a translated no-comment placeholder

#### Scenario: Long comment stays accessible

- **WHEN** a log comment is too long to display in full
- **THEN** the visible text SHALL be truncated while the complete comment remains available to assistive technologies and on hover or focus

### Requirement: Editable per-task export comment

Each Ready task SHALL have an editable comment sent as the remote log's note: the labelled in-place export comment on its collapsed row, shown in the review before confirming. It SHALL default to the comment of the latest fetched remote log for its issue, else the task name; an empty value SHALL fall back to the task name. It SHALL be page state for the day, never stored locally and never renaming the task. Sent and non-exportable rows SHALL show the task name as text instead.

#### Scenario: Comment defaults to the task name

- **WHEN** a linked Ready task has no fetched remote log with a comment
- **THEN** its export comment SHALL default to the task name

#### Scenario: Comment defaults to the last remote log comment

- **WHEN** the task's linked issue has a fetched remote log carrying a comment
- **THEN** its export comment SHALL default to that comment

#### Scenario: Edited comment is what gets sent

- **WHEN** the user edits a Ready task's export comment and confirms the export
- **THEN** the review phase SHALL have shown the edited value and the remote log SHALL be created with it

#### Scenario: Empty comment falls back

- **WHEN** the user clears a task's export comment and exports
- **THEN** the remote log SHALL be created with the task name instead of an empty note

#### Scenario: Comments are not persisted locally

- **WHEN** the user edits the export comment and then reloads the page or navigates to another day
- **THEN** the edited values SHALL NOT be restored from local storage and the defaults SHALL apply again

#### Scenario: Editing export comment does not rename the local task

- **WHEN** the user commits a different export comment on a Ready row
- **THEN** the local task name SHALL remain unchanged

### Requirement: Row state indicator

Each collapsed row SHALL show its state as an icon in its own column (in the narrow layout under the expansion control, "Narrow Sync rows and the actions column"), with a distinct icon per kind (Ready, Sent, Loading, needs attention, not exportable) and never color alone, explained as in "Row state explanation". A row whose problem its own field or the page's alert already shows ("Needs-attention state for fixable rows") SHALL have no visible icon, its label and reason still in that cell for assistive technology. While activities load, a linked never-exported row SHALL keep Ready's title, duration and activity chrome, inactive. Expanded read-only and Sent rows SHALL show name, tracked time and loaded remote logs.

#### Scenario: Activities in flight show Loading, not blocked

- **WHEN** a linked never-exported task is waiting on remote activities
- **THEN** its state SHALL be the Loading kind and SHALL NOT use the not-exportable label

#### Scenario: Kinds differ by icon

- **WHEN** rows of different kinds are shown
- **THEN** each kind SHALL use a different icon shape, so the kinds can be told apart without color

#### Scenario: State column header is for assistive technology

- **WHEN** the list shows its column headers
- **THEN** the state column SHALL have a header that assistive technology reads and that is not visible

### Requirement: Row state explanation

A visible state icon SHALL open an explanation with the short state label as its title and the full reason as its own sentence under it: on hover and focus with a fine pointer, above the icon, and on a tap under a coarse pointer ("State explanation placement by touch"), closed by a tap outside. The icon SHALL look pressed while a tapped explanation is open. The icon's accessible name SHALL give the label followed by the reason.

#### Scenario: State reads as label and reason

- **WHEN** the user hovers or focuses a row's state icon
- **THEN** the explanation SHALL show the translated state label as its title and the full reason under it

#### Scenario: State by touch

- **WHEN**, under a coarse pointer, the user taps a row's state icon
- **THEN** the same title and reason SHALL open in a popover, the icon SHALL look pressed while it is open, and a tap outside SHALL close it

#### Scenario: State for assistive technology

- **WHEN** assistive technology reads a row's state icon
- **THEN** its accessible name SHALL give the translated state label followed by the full reason

### Requirement: State explanation placement by touch

Under a coarse pointer, at every width, a tapped state explanation SHALL open 8 px below its icon, so the row's Task stays readable, and leave each control of the list under it whole: covered entirely or cleared by 8 px. When below cuts a control and above the icon, under the top bar, does not, it SHALL open above; when both cut one, it SHALL open below, grown down until it covers that control, its title and reason centred in it. From the `sm` breakpoint it SHALL start at the icon and end at least 8 px before the row's Issue column; below `sm` it SHALL run across the page within its 16 px gutters.

#### Scenario: Explanation below the icon

- **WHEN**, under a coarse pointer, the user taps the state icon of a row whose explanation fits below it without cutting a control
- **THEN** the explanation SHALL open 8 px below the icon

#### Scenario: Explanation above the icon

- **WHEN**, under a coarse pointer, the explanation would cut a control of the next row below the icon but leaves the controls above it whole
- **THEN** it SHALL open 8 px above the icon

#### Scenario: Explanation grown over a control

- **WHEN**, under a coarse pointer, the explanation would cut a control both below and above the icon
- **THEN** it SHALL open below the icon and grow down until it covers that control whole, its title and reason centred in the grown box

#### Scenario: Explanation width by breakpoint

- **WHEN**, under a coarse pointer, the user taps a state icon from the `sm` breakpoint, then below it
- **THEN** the first explanation SHALL start at the icon's start edge and end at least 8 px before the row's Issue column, and the second SHALL run 16 px from both edges of the screen

### Requirement: Two-line Sync rows below 52rem

When the list is narrower than 52rem and not in the narrow layout (`ui-shared-components`), each task row SHALL take two lines on the list's columns: expansion, state, export comment and the issue reference, running to the export duration's end edge, first; activity, starting under the export comment, then tracked and export duration second. Each column caption SHALL sit on the line it labels. An issue title SHALL wrap to a second line before it is truncated. An expanded remote log SHALL put its activity on a second line under its comment.

#### Scenario: Rows take two lines

- **WHEN** the Remote Sync list is 48rem wide
- **THEN** each task row SHALL show state, export comment and issue on its first line, and activity, tracked and export duration on its second, without horizontal overflow

#### Scenario: Captions follow their lines

- **WHEN** the list's rows take two lines
- **THEN** its header row SHALL caption export comment and issue on its first line, and activity, tracked and export duration on its second

#### Scenario: A long issue title wraps

- **WHEN** a linked issue's title is longer than its cell in two-line rows
- **THEN** it SHALL wrap onto a second line and end with an ellipsis only there, its full title still available on hover and focus, with the Tracker's name under it

### Requirement: Narrow Sync rows and the actions column

In the narrow layout (`ui-shared-components`) a task row SHALL use three lines: expansion and export comment first, the comment running to the durations' end edge; the state icon under the expansion control, then the issue reference with tracked time at its end second; activity with export duration third, export duration marked as following tracked. A caption band above the rows SHALL label the same lines. The actions column SHALL be present and empty, sized for one icon button, so a later action does not reflow the row.

#### Scenario: Narrow list uses three lines

- **WHEN** the Remote Sync list uses the narrow layout
- **THEN** each task row SHALL show the expansion control and export comment on its first line, the state icon, issue and tracked time on its second, and activity and export duration on its third, without horizontal overflow

#### Scenario: Captions on the lines they label

- **WHEN** the Remote Sync list uses the narrow layout
- **THEN** a caption band above its rows SHALL show "Export comment" on its first line, the issue and tracked time captions on its second, and the activity and export duration captions on its third, each over the lane it labels

#### Scenario: A row with nothing to set takes two lines

- **WHEN**, in the narrow layout, a row is outside the export with no activity to show, such as a Local project's Task or one without a linked issue
- **THEN** it SHALL leave out its third line, its activity and export duration still read by assistive technology

#### Scenario: First lines sit at one height

- **WHEN**, in the narrow layout, a Sent or read-only row shows its export comment as text and a Ready row shows it as a field
- **THEN** both first lines SHALL take the field's height, so expansion controls and first texts line up down the list

#### Scenario: A long issue title wraps with its number

- **WHEN**, in the narrow layout, a linked issue's number and title are longer than one line
- **THEN** they SHALL wrap as one block of text, the title's second line starting under the number, and end with an ellipsis only on that second line, the Tracker's name on a muted line under them and tracked time level with their first line

#### Scenario: Actions column is reserved and empty

- **WHEN** a Ready or Sent row is rendered
- **THEN** its actions cell SHALL occupy space and SHALL contain no button or menu

### Requirement: Activity load errors stay in their cell

When a row's activities fail to load, its activity cell SHALL show an error icon, whose accessible name and tooltip carry the translated message, the tooltip opening on a tap under a coarse pointer, and the retry action, without widening the column, unless the page's alert covers the failure ("The page alert covers a row's failed activities"). Guidance that needs more room, such as browser-extension setup or an approval request, SHALL appear in a full-width row directly under the task row, visible without expanding it.

#### Scenario: Failure shows a compact error

- **WHEN** a row's activity fetch fails
- **THEN** its activity cell SHALL show an error icon with the translated message as its accessible name and tooltip, plus an icon-only retry whose accessible name and tooltip say it reloads the activities, and no column SHALL change its width

#### Scenario: Extension guidance gets its own row

- **WHEN** the failure needs browser-extension setup or approval
- **THEN** a full-width row directly under the task row SHALL show the translated guidance and, when applicable, the approval request action, while the row is collapsed, and the cell's retry SHALL be a labelled action that checks the extension again

#### Scenario: A successful retry clears both

- **WHEN** a retry loads the activities
- **THEN** the error icon and the guidance row SHALL disappear and the activity select SHALL be shown

### Requirement: The page alert covers a row's failed activities

When a row's activities and its remote logs both failed to load for a reason other than the browser extension, the page's alert names its Tracker and its Retry reloads both. The row's activity cell SHALL then show only a dimmed "–", the failure stated for assistive technology, with no error icon and no retry of its own, so the alert is the one recovery point.

#### Scenario: Failure the page alert covers shows a dash

- **WHEN** a row's activities and its remote logs both failed to load for a reason other than the browser extension
- **THEN** its activity cell SHALL show a dimmed "–" whose visually hidden text gives the translated failure, with no error icon and no retry of its own

#### Scenario: Extension failure keeps its row guidance

- **WHEN** a row's activities failed because of the browser extension while its remote logs failed too
- **THEN** the row SHALL keep its error icon, its retry and its guidance row ("Activity load errors stay in their cell")

### Requirement: Expanded details are rows on the task columns

Expanding a row SHALL reveal information only, as rows of the same list: the task's completed local entries that day, each duration in the tracked column, then the same-day current-account remote logs for its issue (`remote-sync-export`), each with its match state (a check mark when Matched, for assistive technology only when Unmatched) in the state column, duration in the export duration column and reconciliation action in the actions column. It SHALL offer no duration editors, rounding alternatives, comment editors or entry selection.

#### Scenario: Local entries line up under tracked

- **WHEN** a task row is expanded
- **THEN** each local entry's duration SHALL share the tracked column's end edge, and its clock range SHALL start on the title column's start edge

#### Scenario: Entries follow the Timer view's order

- **WHEN** a task row with several entries is expanded
- **THEN** its entries SHALL be listed latest first, the order of the Timer view's expanded Task

#### Scenario: Remote logs line up under the export duration

- **WHEN** a linked task row is expanded and its remote logs are loaded
- **THEN** each log's duration SHALL share the export duration column's end edge, a Matched log's check mark SHALL sit in the state column, and its action in the actions column

#### Scenario: Remote logs read as already in the tracker

- **WHEN** a linked task row is expanded and its remote logs are loaded
- **THEN** the logs SHALL sit under a heading saying they are already in the tracker, with a "Logged" caption over the export duration column; each log's duration SHALL carry no visible label but SHALL have an accessible name naming it as time already in the tracker, a Matched log's state icon SHALL say the same in its tooltip and accessible name, and its number and comment SHALL start on the title column's start edge

#### Scenario: Narrow details start on the export comment's edge

- **WHEN** a task row is expanded in the narrow layout and a remote log's comment is longer than one line
- **THEN** its entries and remote logs SHALL start on the export comment's start edge, a Matched log's check mark in the lane of the expansion control, and the log's number and comment SHALL wrap as one block of text instead of being truncated

#### Scenario: Unmatched log has no state icon

- **WHEN** an expanded row lists an Unmatched remote log
- **THEN** its state column SHALL show no icon, its Match action showing that it is not counted yet, and assistive technology SHALL still read its Unmatched state

#### Scenario: Unlinked row has no remote-logs section

- **WHEN** an unlinked or not-exportable task row is expanded
- **THEN** the detail SHALL show local entries and SHALL NOT show a remote-logs section

#### Scenario: Remote-logs states are full-width rows

- **WHEN** a linked row's remote logs are loading, failed, or empty
- **THEN** the remote-logs section SHALL show that state in a row spanning the content columns, the failure with a retry action

#### Scenario: Details are not an editor

- **WHEN** a ready task row is expanded
- **THEN** the detail SHALL NOT offer duration, comment, rounding, or entry-selection controls

### Requirement: Day total summary

Once above the list, the page SHALL show the labelled **day total**: every completed entry of the day, untitled, Sent and blocked time included, equal to the Timer view's total for that day. It SHALL update at once when the day's entries change.

#### Scenario: Day total matches the Timer view

- **WHEN** the user compares the Remote Sync day total with the Timer view's total for the same day
- **THEN** the two SHALL be equal

#### Scenario: Day total includes every completed entry

- **WHEN** a day contains Ready, Sent, blocked and untitled time
- **THEN** the day total SHALL include all of it

### Requirement: In-trackers summary with an export forecast

Next to the day total the page SHALL show **in trackers**: as its figure, the current account's same-day logs on the issues linked to the day's tasks (`remote-sync-export`), the time already in the trackers. A subordinate forecast line SHALL give the export durations of the rows not sent yet, labelled as time to export and time awaiting an activity, and, when any is left, the total if exported (logs plus those export durations). It SHALL update at once when an export duration changes and after Export or a log refresh.

#### Scenario: Logs lead, the forecast follows

- **WHEN** the day's linked issues hold remote logs and Ready rows with a chosen activity have export durations
- **THEN** the summary's figure SHALL equal the logs' durations, and its forecast line SHALL give the export durations as time to export and the logs plus those export durations as the total if exported

#### Scenario: A Ready row counts before its activity is chosen

- **WHEN** a Ready row shows an export duration but no activity is chosen yet
- **THEN** the forecast line SHALL give that duration as time awaiting an activity, apart from the time to export, and include it in the total if exported, without a count of rows

#### Scenario: Nothing left to export

- **WHEN** no row that is not sent yet has a non-zero export duration
- **THEN** the forecast line SHALL show `0:00` to export and no total if exported

#### Scenario: Logs added outside OSI are included

- **WHEN** a linked issue holds a same-day log of the current account that no export created
- **THEN** that log's duration SHALL be part of the summary's figure

#### Scenario: A log shared by two tasks counts once

- **WHEN** two tasks of the day are linked to the same issue
- **THEN** each of that issue's logs SHALL be counted once

#### Scenario: Zero export duration lowers the summary

- **WHEN** a Ready row's export duration is set to `0`
- **THEN** the forecast's time to export and total if exported SHALL drop by that row's previous export duration at once

#### Scenario: Exported time moves into the figure

- **WHEN** Export finalizes and the logs are refreshed
- **THEN** the exported durations SHALL count in the summary's figure and SHALL NOT count again in the forecast

### Requirement: In-tracker summary without complete logs

While any tracker's logs for the day are loading, the in-tracker summary SHALL show no number and say that logs are loading. When a tracker's logs fail or cannot be fetched, its figure SHALL be a dimmed "–" captioned "Not loaded", and one alert under the summaries SHALL say why: the trackers that did not answer in its title, each other reason once in a line naming its trackers, with one Retry where one exists. It SHALL never show a partial sum.

#### Scenario: Loading logs show no number

- **WHEN** the page is waiting for any tracker's logs
- **THEN** the summary SHALL show no number and an announced loading state

#### Scenario: A tracker that did not answer is named in the alert's title

- **WHEN** one tracker does not answer the logs request and another's logs load
- **THEN** the summary's figure SHALL be a dimmed "–" captioned "Not loaded", and the alert under the summaries SHALL be titled with that tracker ("Acme OpenProject did not answer"), say that its remote logs could not be loaded and the local time is unchanged, and offer one Retry

#### Scenario: An unavailable tracker shows the reason

- **WHEN** a tracker's logs cannot be fetched on this device, for example an extension tracker on mobile
- **THEN** the summary's figure SHALL be a dimmed "–" captioned "Not loaded", and the alert SHALL state why in a line naming the tracker, without a retry action

#### Scenario: Several trackers share one alert

- **WHEN** the logs of two trackers fail for the same reason
- **THEN** the alert SHALL state that reason once, naming both trackers, as in "Acme OpenProject and Globex Redmine did not answer"

#### Scenario: Logs and activities failed together

- **WHEN** a tracker does not answer the logs request and its rows' activities failed to load too
- **THEN** the alert SHALL say that nothing can be exported until the trackers load and that the local time is unchanged, and its one Retry SHALL reload both

### Requirement: Needs-attention state for fixable rows

A row that cannot be exported because of something the user can act on SHALL use a **needs attention** state kind: no Project, a missing Tracker, no linked issue, an issue in another Tracker than the Project's, activities that failed to load, or a Ready row with a non-zero export duration and no activity chosen yet. It SHALL show the warning-colored icon, except where the row's own field shows the gap, an unlinked row with a usable tracker (its link action) and a Ready row awaiting an activity (its empty activity field), and where the page's alert covers its failed activity load. A row excluded by design (a local Project, an unsupported system, no activity offered by the tracker) SHALL use the neutral **not exportable** kind.

#### Scenario: Fixable rows need attention

- **WHEN** a row has no Project or a missing Tracker, or its activities failed to load
- **THEN** its state SHALL be the needs-attention kind, with its own icon and the warning color

#### Scenario: A gap the row's field shows carries no mark

- **WHEN** a row has no linked issue but a usable tracker, or a Ready row has a non-zero export duration and no activity chosen
- **THEN** its state SHALL be the needs-attention kind without a visible icon or warning color, its link action or empty activity field showing what is missing, and assistive technology SHALL still read the needs-attention label and the reason in the state cell

#### Scenario: A failure the page alert covers carries no mark

- **WHEN** a row's failed activity load is covered by the page's alert ("The page alert covers a row's failed activities")
- **THEN** its state SHALL be the needs-attention kind without a visible icon or warning color, and assistive technology SHALL still read the needs-attention label and the reason in the state cell

#### Scenario: Excluded rows stay neutral

- **WHEN** a row belongs to a local Project or to a tracker with an unsupported system
- **THEN** its state SHALL be the not-exportable kind, without the warning color

#### Scenario: Every kind has a label

- **WHEN** assistive technology reads the state of a needs-attention row, including an unlinked one
- **THEN** the accessible name, and the tooltip where the icon shows, SHALL start with the translated needs-attention label, followed by the full reason

### Requirement: The day total counts the running time entry

While a Time entry that started on the displayed day, in the user's timezone, is running, the day total SHALL include its elapsed time, live, as the Timer view's total does. The total's caption SHALL say what it counts and show the running part apart from the completed part. When the entry stops, the total SHALL NOT drop while the day reloads.

#### Scenario: A running time entry is shown apart

- **WHEN** a Time entry that started on the displayed day is running
- **THEN** the day total SHALL include its elapsed time, live, and its caption SHALL show the completed part (what the rows' tracked durations add up to) and the running part separately

#### Scenario: Running time entry of another day

- **WHEN** the running Time entry started on a different day in the user's timezone
- **THEN** the displayed day's total SHALL NOT include it

#### Scenario: Caption without a running time entry

- **WHEN** no Time entry of the displayed day is running
- **THEN** the caption SHALL say that the total counts the day's stopped Time entries, as in the Timer view

#### Scenario: Stopping the timer keeps the total

- **WHEN** the running time entry of the displayed day stops
- **THEN** the day total SHALL NOT drop below the stopped entry's time while the page reloads the day, and SHALL then include it as completed time
