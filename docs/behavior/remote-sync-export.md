# remote-sync-export

## Purpose

Define how a reviewed day is exported to the configured tracker from the Remote Sync page: the server-side day-review aggregate the page reads, the task/day selection rule with no local locking, same-day current-account remote logs as context, browser orchestration under `client` or `extension` transport, the confirm/run/report dialog, per-task outcome reporting, non-locking export records, and the deterministic export request key that makes retries reconcilable. The page layout, row states, durations and editors are specified in `remote-sync-review`.

## Requirements

### Requirement: Day-review data is aggregated server-side and user-scoped

An authenticated endpoint SHALL return a date's day review: per task with entries that day, its id and name, project and optional tracker name, unrounded total, the tracker settings its state needs (system type, rounding rule, direct-browser capability, base URL, id) and any remote issue reference, and the untitled total. It SHALL be user-scoped with ISO timestamps, and SHALL NOT include credentials, required-field defaults or a client. An invalid date SHALL get a `{ messageKey, params }` error.

#### Scenario: Aggregate returns one row per task with tracker and link state

- **WHEN** an authenticated user requests the day review for a valid date
- **THEN** the response SHALL contain one row per Task with entries that day, carrying the summed duration, resolvable tracker surface when present, and issue reference when present

#### Scenario: Foreign data is never included

- **WHEN** another user has entries on the same date
- **THEN** the response SHALL contain only the authenticated user's tasks and entries

#### Scenario: Invalid date is rejected

- **WHEN** the date parameter is missing or not a valid calendar date
- **THEN** the endpoint SHALL respond with a 422 `{ messageKey, params }` validation error

#### Scenario: No credentials in the payload

- **WHEN** the day review is returned for projects with trackers
- **THEN** the payload SHALL include no API key or credential material

#### Scenario: No required-field defaults in the payload

- **WHEN** the day review is returned for projects with trackers
- **THEN** the tracker configuration surface SHALL NOT include `requiredFieldDefaults`

### Requirement: A task's whole day is exported without local locking

A Ready task's export SHALL include every completed local entry attributed to that task on the requested local date. The page SHALL NOT offer per-entry selection; the task/day is the selection. A successful export SHALL NOT prevent any of those entries from later being edited, deleted, or reassigned, and SHALL NOT lock its Task. Sent rows SHALL NOT be exported again from this page.

#### Scenario: Every completed entry of the day is included

- **WHEN** a Ready row is exported
- **THEN** every completed entry of that task for the day SHALL be included in the remote log and the export record

#### Scenario: No subset of a day can be exported

- **WHEN** a Ready row is expanded
- **THEN** its local entries SHALL be listed without selection controls and the user SHALL NOT be able to export a subset of that task's day entries from this page

#### Scenario: Exported local data remains mutable

- **WHEN** an export has been finalized successfully
- **THEN** normal authorized entry and task mutations SHALL remain available

### Requirement: Current-account remote logs provide same-day context

The page SHALL fetch only the credential's own logs for the date and linked issues via the current-user filter (`remote-adapter-contract`) without an account request, one paginated fetch per tracker. Each log SHALL show by its task, Matched or Unmatched per tracker-scoped export records, with eligible reconciliation actions, and SHALL NOT create export records, change review values or block export. Refreshing follows "Refreshing the day's remote logs".

#### Scenario: Same-day logs for the current account are displayed

- **WHEN** the current remote account has logs on a linked issue for the selected date
- **THEN** each log SHALL be displayed with stable details and an explicit Matched or Unmatched state

#### Scenario: No account request precedes the log fetch

- **WHEN** the page loads a day with linked tasks on a tracker
- **THEN** the tracker SHALL receive the log fetch without a preceding current-account request

#### Scenario: One log fetch per tracker

- **WHEN** a day has several linked tasks on one tracker
- **THEN** the page SHALL issue a single same-day log fetch for that tracker covering all their issues

#### Scenario: Other accounts are excluded

- **WHEN** other accounts have logs on the same issue and date
- **THEN** their logs SHALL NOT be displayed or reconciled

#### Scenario: Remote logs do not change export eligibility

- **WHEN** one or more contextual remote logs are displayed
- **THEN** review values and export eligibility SHALL remain controlled by local page state and export records

#### Scenario: Remote-log fetch fails

- **WHEN** remote-log context cannot be loaded
- **THEN** the row SHALL show an accessible retryable error without claiming no logs exist or blocking an otherwise valid export

### Requirement: Refreshing the day's remote logs

After a task's export finalizes, the page SHALL refetch that tracker's day logs without discarding unrelated cached remote state. An explicit retry of a failed log fetch SHALL discard that tracker's cached state and fetch afresh.

#### Scenario: Post-finalization refresh is a log fetch only

- **WHEN** a task's export finalizes successfully
- **THEN** the page SHALL refetch that tracker's day logs and SHALL NOT issue any other remote request for the refresh

### Requirement: Successful exports persist non-locking export records

For every remote log created, matched and finalized, the application SHALL persist a user- and tracker-scoped export record: task, local date, remote issue and log ids, exact remote duration, required-field values, covered completed entry ids, and timestamps. With an export record for the task/date, the row SHALL be Sent and SHALL NOT create another remote log from that page. Removing the export record after confirmed remote deletion SHALL make the task/day exportable again.

#### Scenario: Successful export stores an exact export record

- **WHEN** the tracker creates a log and local finalization succeeds
- **THEN** the export record and covered-entry associations SHALL be persisted atomically with submitted values

#### Scenario: Existing export record prevents another export

- **WHEN** a task/date already has a finalized export record
- **THEN** the row SHALL be Sent and Export SHALL NOT include it

#### Scenario: Sent row offers no repeat export

- **WHEN** a task/date already has a finalized export record
- **THEN** the row SHALL remain Sent and no repeat-export confirmation SHALL be offered

#### Scenario: New entries can be exported later

- **WHEN** entries are added after an earlier export and that export is subsequently deleted remotely
- **THEN** removal of its export record SHALL make all completed entries for the task/day exportable again

#### Scenario: Confirmed deletion clears the export record

- **WHEN** a matched remote log is confirmed deleted or absent
- **THEN** its export record and covered-entry associations SHALL be removed atomically

#### Scenario: Stale or foreign finalization is rejected

- **WHEN** finalization references data outside the authenticated user's matching task/day
- **THEN** the endpoint SHALL reject it without persisting a partial export record

### Requirement: Finalization records an export of a day that is already Sent

Finalizing an export SHALL store its export record even when the task/date already has one, since the remote log exists in the tracker either way. Only the page refuses to export a Sent row again. Matching an Unmatched remote log onto a Sent task/date stays refused ("Unmatched remote log can be matched to a local task day" in `remote-log-reconciliation`).

#### Scenario: Second export of a Sent day is recorded

- **WHEN** finalization arrives with a new remote log id and a new request key for a task/date that already has an export record
- **THEN** the server SHALL store a second export record for that task/date

### Requirement: An export record's remote issue is in its Project's tracker

Finalization SHALL be refused with a 422 `{ messageKey }` error, storing nothing, when the task's remote issue is in another tracker than the task's Project, or the Project has no tracker. The export record SHALL always name the tracker of the task's Project.

#### Scenario: Task linked in another tracker than its Project

- **WHEN** a task's Project has moved to another tracker while the task keeps its remote issue in the old one, and an export of that task is finalized
- **THEN** the server SHALL reject it and store no export record

### Requirement: Export reports per-task outcomes without claiming strict idempotency

The page SHALL create at most one remote log for each included Ready task. After all scheduled tasks reach a terminal outcome, the confirmation dialog SHALL close and the day review SHALL refresh. A success toast SHALL be shown only when every included task finalized locally; otherwise a warning toast SHALL be shown. Successfully finalized rows SHALL become Sent, while failed or unattempted rows SHALL remain actionable. A known finalized remote log ID SHALL never be recreated automatically.

#### Scenario: Entire batch succeeds

- **WHEN** every included task is remotely created and locally finalized
- **THEN** the dialog SHALL close, the refreshed rows SHALL be Sent, and a success toast SHALL appear

#### Scenario: Mixed batch outcomes remain visible

- **WHEN** at least one included task does not finalize successfully
- **THEN** the dialog SHALL close, successful rows SHALL be Sent, remaining rows SHALL be actionable, and a warning toast SHALL appear

#### Scenario: Excluded tasks are not sent

- **WHEN** a task is Sent, blocked, has zero duration, or lacks a selected activity
- **THEN** no remote creation SHALL be attempted for that task

#### Scenario: Local finalization fails after remote creation

- **WHEN** remote creation succeeds but local finalization fails
- **THEN** the refreshed row SHALL remain actionable and the batch SHALL produce a warning toast

#### Scenario: Known finalized operation is not automatically recreated

- **WHEN** finalization is retried with a known finalized remote log ID
- **THEN** the stored result SHALL be returned without creating another remote log

### Requirement: Browser orchestration supports direct and extension transport

The browser SHALL orchestrate remote reads, at most one remote creation per included task, and local finalization under `client` or `extension`. Both modes SHALL provide equivalent provider behavior, retries, deduplication, and per-task isolation. `client` SHALL call the tracker directly; `extension` SHALL use the approved desktop extension. Neither mode SHALL send tracker credentials through OSI APIs, and execution SHALL NOT silently fall back between modes.

#### Scenario: Client execution mode completes the two-phase operation

- **WHEN** a `client` tracker exports a task
- **THEN** the browser SHALL create the remote log directly and finalize its remote ID locally

#### Scenario: Extension completes the two-phase operation

- **WHEN** an `extension` tracker exports a task on a supported desktop browser
- **THEN** the extension SHALL create the remote log and the browser SHALL finalize its remote ID locally

#### Scenario: Extension is unavailable on mobile

- **WHEN** Remote Sync loads an `extension` tracker on mobile
- **THEN** affected rows SHALL expose an actionable unavailable state and SHALL NOT attempt or fall back to direct execution

#### Scenario: Transport failures remain isolated and retryable

- **WHEN** one supported transport operation fails
- **THEN** its task SHALL expose the appropriate retryable state without blocking unaffected tasks

### Requirement: Export runs through a review, running and report dialog

Activating Export SHALL open a confirmation ("Confirmations are compact" in `ui-shared-components`) listing only the included tasks, each with its title, destination and export duration. Export SHALL include every Ready row with non-zero duration and a selected activity. No remote request SHALL occur before confirmation. Cancelling SHALL close the dialog without changing page state or tracker data. While export is running, duplicate confirmation SHALL be prevented.

#### Scenario: Review lists exactly what will be sent

- **WHEN** Export is activated with eligible rows
- **THEN** the dialog's description SHALL say how many remote logs it creates, in which Trackers and for which day, the day without its weekday (for example "Creates 1 remote log in Acme OpenProject for December 3."), then the dialog SHALL list each included title with its duration and, under it, its Tracker, issue and activity, plus their total when more than one task is included

#### Scenario: One included task shows no separate total

- **WHEN** exactly one task is included
- **THEN** the dialog SHALL show its duration once, on its row, without a separate total

#### Scenario: Skipped tasks are stated with reasons

- **WHEN** the day contains ineligible tasks
- **THEN** their durable row states SHALL state why they are excluded, and the dialog SHALL say how many tasks, neither included nor Sent, it leaves out ("5 tasks won’t be exported"), then give one line per reason with its count ("3 without an activity", "1 without an issue", "1 in a local project"), without listing the tasks

#### Scenario: Nothing is sent before confirmation

- **WHEN** the confirmation is open
- **THEN** no remote creation or local finalization SHALL have occurred

#### Scenario: Cancelling changes nothing

- **WHEN** the user cancels confirmation
- **THEN** no remote creation or local finalization SHALL occur

#### Scenario: Confirmation advances to the running phase

- **WHEN** the user confirms the batch
- **THEN** export SHALL begin and the dialog SHALL prevent dismissal or duplicate confirmation until complete

#### Scenario: Export is disabled when nothing is Ready

- **WHEN** no Ready row has non-zero duration and a selected activity
- **THEN** Export SHALL be disabled

### Requirement: Export request key makes a retry reconcilable

Each task attempt SHALL carry a deterministic request key from the task, local date, entry ids and export duration, sent with finalization and stored with the export record, unique per user. Finalizing with a key that already has a record SHALL return that record instead of storing another. Finalizing a known remote log id again SHALL reuse its key, with no second remote log. Exporting an Unverified Export again SHALL use a new key of its own. Export records without a key SHALL stay valid; key reconciliation applies only to keyed records.

#### Scenario: Finalization stores the request key

- **WHEN** a task export is finalized successfully
- **THEN** the persisted export record SHALL carry the request key generated for that attempt

#### Scenario: Repeated finalization with the same key is reconciled

- **WHEN** finalization is received again with a key that already has a stored export record
- **THEN** the server SHALL return the stored result and SHALL NOT persist a second export record

#### Scenario: Concurrent finalization of the same attempt

- **WHEN** two finalizations with the same request key arrive at the same time
- **THEN** both SHALL return the one stored export record, and neither SHALL fail with a server error

#### Scenario: Finalizing a known remote log again creates no second remote log

- **WHEN** a task's finalization failed after its remote log identifier was received, and it is finalized again
- **THEN** the same remote log SHALL be finalized under the same key and no other remote log SHALL be created

#### Scenario: Changing the export changes the key

- **WHEN** the user alters the entry selection or export duration and exports the same task again
- **THEN** the generated key SHALL differ and the export SHALL be treated as a new, separate export

#### Scenario: Legacy records without a key remain valid

- **WHEN** export records without a request key are read
- **THEN** they SHALL remain valid and reconciliation SHALL apply only to records carrying a key

### Requirement: A lost Export result leaves an Unverified Export

When an attempt's result is lost, so its remote log may or may not be in the tracker, the row SHALL become an Unverified Export: it needs attention, states why, and is left out of Export. The browser that ran the attempt SHALL keep this state across reloads; other browsers do not see it. It SHALL NOT be resolved automatically and SHALL NOT be sent again unless the user asks.

#### Scenario: A lost result is Unverified, also after a reload

- **WHEN** a task's remote creation was dispatched but its result never arrived
- **THEN** the row SHALL say that the remote log may already be in the tracker, SHALL be counted among the tasks left out of Export as needing attention, and SHALL stay so after the page reloads in the same browser, with no remote request sent again

### Requirement: An Unverified Export is matched or exported again

An Unverified Export row SHALL open expanded on the day's remote logs, where its remote log can be matched as an Unmatched remote log ("Unmatched remote log can be matched to a local task day" in `remote-log-reconciliation`). Its Export again action SHALL first warn that the lost Export may already have created the remote log, so exporting again may create a duplicate. Confirmed, it SHALL export the row as its editors show it, as a new Export.

#### Scenario: Matching the remote log settles it

- **WHEN** the user matches the lost Export's remote log to the row
- **THEN** the row SHALL be Sent and SHALL no longer need attention

#### Scenario: Export again asks first

- **WHEN** the user activates Export again
- **THEN** a confirmation SHALL warn about a possible duplicate, and no remote request SHALL occur unless the user confirms

#### Scenario: Export again fails

- **WHEN** a confirmed Export again fails
- **THEN** the failure SHALL be shown and the row SHALL stay an Unverified Export

### Requirement: A known remote log id is recorded when the day opens

When an attempt's remote log id arrived but saving its export record failed, the next time the day opens the export record SHALL be saved automatically, without any tracker request. If saving fails again, the row SHALL need attention, say that the remote log is in the tracker but its export was not saved, and offer Retry, which saves it again without any tracker request.

#### Scenario: The day opens again

- **WHEN** the day opens in the browser that received the remote log id
- **THEN** its export record SHALL be saved under the attempt's key, with no tracker request, and the row SHALL be Sent

#### Scenario: Saving fails again

- **WHEN** saving the export record fails again on opening the day
- **THEN** the row SHALL need attention with Retry, and Retry SHALL save it without any tracker request

### Requirement: The Unverified state clears once the day is Sent

An Unverified Export SHALL clear as soon as the task's day is Sent, whichever route recorded it: Export, matching a remote log, or Import.

#### Scenario: Import records the day

- **WHEN** an Import records the task's day and the day opens again
- **THEN** the row SHALL be Sent and SHALL no longer need attention

### Requirement: Unavailable Export states why

While Export is disabled because nothing can be exported, it SHALL stay in place, keep its solid primary look at a reduced opacity, so it still reads as the page's main action, and give a short translated reason: the trackers cannot be reached when rows' activities failed to load, the next step (selecting an activity for a counted number of tasks) when Ready rows with time lack one, otherwise that no task is ready. The reason SHALL be the disabled Export's tooltip on hover and keyboard focus (`ui-accessibility`) and, on wide layouts, a line directly under Export, aligned to its end, with a warning icon unless the page already shows the problem as a warning.

#### Scenario: Activity still needed

- **WHEN** the only Ready rows with a non-zero export duration, two of them, have no activity chosen
- **THEN** Export SHALL be disabled and its reason SHALL name the next step with the count, for example "Select an activity for 2 tasks"

#### Scenario: Disabled Export keeps the primary look

- **WHEN** Export is disabled, in the light or the dark theme
- **THEN** it SHALL keep its solid primary fill and label at a reduced opacity, in the place where the enabled Export shows

#### Scenario: Reason sits under Export

- **WHEN** Export is disabled on a wide layout
- **THEN** its reason SHALL show in a line directly under Export, ending at Export's end edge, and the header controls SHALL NOT move whether or not a reason shows

#### Scenario: Trackers cannot be reached

- **WHEN** a row's activities failed to load and no row can be exported
- **THEN** Export's reason SHALL read "Trackers unavailable", and its line under Export SHALL be muted, without the warning icon, since the page's alert or the row already shows the failure

#### Scenario: Reason from the keyboard

- **WHEN** a keyboard user moves focus to the disabled Export
- **THEN** the reason SHALL be shown in a tooltip and be part of what assistive technology reads

#### Scenario: Narrow layout keeps the tooltip

- **WHEN** the page is viewed at a narrow viewport and Export is disabled
- **THEN** the reason SHALL remain available from the tooltip, even where the line under the header is not shown

#### Scenario: Exporting is not a stated reason

- **WHEN** Export is disabled because an export is running
- **THEN** no reason SHALL be shown
