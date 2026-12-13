# tracking-api

## Purpose

Define the HTTP contract for time entries: starting a live timer or creating a manual entry, the single-running-entry invariant, title-to-task resolution within project scope, stop/retitle/timestamp edits, reading the running time entry, derived durations, the instant-range list and the timer-view feed, bulk assignment of untitled entries, deletion with task garbage collection, and day-scoped reassignment of entries to a task. All endpoints follow `core-api-conventions` (authentication, CSRF, the translated error contract, strict per-user isolation, boundary validation). The top-bar widget and the timer view page that drive these endpoints are specified in `tracking-timer-widget` and `tracking-timer-view`.

## Requirements

### Requirement: Start a live timer

`POST /api/time-entries` SHALL start a live timer: an entry with `startedAt` at server time and `stoppedAt` `null`. It MAY carry a `title` (trimmed, length-bounded), `projectId` and `taskId`, each optional or `null`. A `taskId` SHALL be one of the user's tasks (foreign or unknown → HTTP 404) and binds the entry directly, ignoring `title` and `projectId`. Otherwise the title resolves to a task; an empty or missing title gives an untitled entry. The `TimeEntryDto` SHALL be returned.

#### Scenario: Start with a title and project

- **WHEN** an authenticated user posts a start request with a non-empty title and an owned `projectId`
- **THEN** the system SHALL create a running time entry (`stoppedAt` null) bound to the resolved task and return the `TimeEntryDto`

#### Scenario: Start bound to an explicit taskId

- **WHEN** an authenticated user posts a start request with a `taskId` identifying one of their own tasks
- **THEN** the system SHALL bind the running time entry directly to that task (with its project and remote reference) and return the `TimeEntryDto`

#### Scenario: Start with a foreign or unknown taskId

- **WHEN** a start request provides a `taskId` owned by another user or that does not exist
- **THEN** the system SHALL respond with HTTP 404 without revealing existence

#### Scenario: Start untitled

- **WHEN** an authenticated user posts a start request with no title and no taskId
- **THEN** the system SHALL create a running time entry with `taskId` `null` and return it

#### Scenario: Invalid project value rejected

- **WHEN** the start request provides a non-null `projectId` that is not a valid uuid
- **THEN** the system SHALL reject the request with `{ messageKey, params }`

### Requirement: Create a manual time entry

The same endpoint SHALL create an already-stopped entry when the request carries an explicit `startedAt`/`stoppedAt` pair of ISO 8601 instants. Sending only one of them SHALL be rejected, as SHALL `stoppedAt` before `startedAt` or a `startedAt` in the future beyond a small clock-skew tolerance, each with `{ messageKey, params }`. Task binding SHALL work as for a live start. A manual entry SHALL NOT stop the running time entry.

#### Scenario: Manual entry created stopped

- **WHEN** an authenticated user posts a request with a valid `startedAt`/`stoppedAt` pair and an optional title
- **THEN** the system SHALL create a stopped entry with those timestamps, bound per the title-resolution rules, and return the `TimeEntryDto`

#### Scenario: Manual creation does not stop the running time entry

- **WHEN** a user with a running time entry creates a manual entry with an explicit `startedAt`/`stoppedAt` pair
- **THEN** the running time entry SHALL remain running and the manual entry SHALL be created as stopped

#### Scenario: Manual pair incomplete or inverted rejected

- **WHEN** the request provides only one of `startedAt`/`stoppedAt`, or `stoppedAt` earlier than `startedAt`, or a `startedAt` in the future
- **THEN** the system SHALL reject the request with `{ messageKey, params }`

### Requirement: At most one running time entry per user

The system SHALL guarantee that an authenticated user has at most one running `TimeEntry` (`stoppedAt IS NULL`) at any time, enforced by the database. When a user starts a new timer while another entry is running, the system SHALL first stop the currently running time entry (setting its `stoppedAt` to the new entry's `startedAt`) and then create the new running time entry, within a single transaction (Toggl stop-on-new-start behavior).

#### Scenario: Starting a new timer stops the running one

- **WHEN** an authenticated user with a running time entry starts a new timer
- **THEN** the previously running time entry SHALL be stopped and exactly one running time entry (the new one) SHALL remain

#### Scenario: Concurrent starts do not create two running time entries

- **WHEN** an authenticated user issues two start requests concurrently
- **THEN** the database SHALL prevent two running time entries and the system SHALL end with exactly one running time entry

### Requirement: Title binds an entry to a Task

An entry's title SHALL be its task's name; entries store no title. A title SHALL resolve to a task in one transaction on `(userId, name, projectId, remoteIssueId)`. A new entry's bare title SHALL bind silently to the most recently used `(userId, name, projectId)` match (`workspace-tasks`), creating an **unlinked** task only when none exists. An explicit remote issue or a retitle of a tasked entry SHALL find or create the exact key. An empty or missing title SHALL leave `taskId` `null`.

#### Scenario: New title creates a task

- **WHEN** a title with no matching task in the target project scope is provided on a **new** entry (start or manual create) with no remote issue
- **THEN** the system SHALL create a new unlinked task in that scope and bind the entry to it

#### Scenario: Existing title matches a task

- **WHEN** a title matches exactly one existing task in the target project scope
- **THEN** the system SHALL bind the entry to that existing task without creating a new one

#### Scenario: Ambiguous title binds to the most recently used task

- **WHEN** a title matches several tasks in the target project scope differing only by remote issue
- **THEN** the entry SHALL bind to the most recently used of them and no new task SHALL be created

#### Scenario: Project-less silent match

- **WHEN** a title with no project matches an existing project-less task of the user
- **THEN** the entry SHALL silently bind to that project-less task

#### Scenario: Empty title leaves the entry untitled

- **WHEN** the title is empty or whitespace-only
- **THEN** the entry SHALL have `taskId` `null` and be shown as "(no task)"

#### Scenario: Retitle of a tasked entry uses the four-part key

- **WHEN** an existing entry that has a task is patched with a new title and no `taskId`
- **THEN** resolution SHALL find-or-create `(userId, name, projectId, remoteIssueId)` using the current task's remote issue and SHALL NOT apply the bare-title most-recently-used tie-break

### Requirement: A Project named in a request is the user's own

A `projectId` value sent to start, manual create, entry patch, bulk assign or reassignment SHALL name one of the user's Projects that is not deleted. A foreign, unknown or deleted Project SHALL fail the whole request with HTTP 404, changing nothing and not revealing whether it exists, also when the title is blank and the entries would stay untitled. A Project carried over from the entry's current task because `projectId` was left out MAY be deleted.

#### Scenario: Another user's Project is not found

- **WHEN** a start, patch, bulk assign or reassignment request names a Project of another user or an unknown id
- **THEN** the system SHALL respond with HTTP 404 and no entry or task SHALL change

#### Scenario: A deleted Project is not found

- **WHEN** a request names one of the user's own Projects that is soft-deleted
- **THEN** the system SHALL respond with HTTP 404 and no entry or task SHALL change

#### Scenario: A blank title does not skip the Project check

- **WHEN** a request with a blank or missing title names a Project of another user, an unknown id or a soft-deleted Project
- **THEN** the system SHALL respond with HTTP 404 and no entry or task SHALL change

#### Scenario: Retitle in a deleted Project

- **WHEN** an entry whose task is in a soft-deleted Project is retitled without a `projectId`
- **THEN** the entry SHALL move to the task of the new name in that same Project

### Requirement: Stop or retitle a running time entry

`PATCH /api/time-entries/[id]` SHALL stop the user's entry (set or request `stoppedAt`), move its `startedAt`, or retitle it. Validation SHALL use the post-patch state: a stopped entry needs `stoppedAt` ≥ `startedAt`, and a still-running time entry SHALL NOT start in the future beyond a small clock-skew tolerance. Overlap with the user's other entries SHALL be allowed. A foreign or unknown id SHALL get HTTP 404 without confirming existence. The updated `TimeEntryDto` SHALL be returned.

#### Scenario: Stop the running time entry

- **WHEN** an authenticated user patches their running time entry with a stop request
- **THEN** the system SHALL set `stoppedAt` and return the stopped `TimeEntryDto`

#### Scenario: Edit the start of a stopped entry

- **WHEN** an authenticated user patches a stopped entry's `startedAt` to an instant at or before its `stoppedAt`
- **THEN** the system SHALL update `startedAt` and return the updated `TimeEntryDto`

#### Scenario: Edit the start of the running time entry

- **WHEN** an authenticated user patches their running time entry's `startedAt` to a past instant
- **THEN** the system SHALL update `startedAt`, the entry SHALL remain running, and elapsed time SHALL derive from the new start

#### Scenario: Future start on a running time entry rejected

- **WHEN** a patch would set a running time entry's `startedAt` to a future instant (beyond clock-skew tolerance)
- **THEN** the system SHALL reject the request with `{ messageKey, params }`

#### Scenario: Start after stop rejected

- **WHEN** a patch would result in `startedAt` later than the entry's effective `stoppedAt`
- **THEN** the system SHALL reject the request with `{ messageKey, params }`

#### Scenario: Stop time before start rejected

- **WHEN** a patch would set `stoppedAt` earlier than the entry's effective `startedAt`
- **THEN** the system SHALL reject the request with `{ messageKey, params }`

#### Scenario: Overlapping entries permitted

- **WHEN** a patch moves an entry's `startedAt` so it overlaps another of the user's entries
- **THEN** the system SHALL accept the change without any overlap error

#### Scenario: Foreign or unknown entry id

- **WHEN** an authenticated user patches an entry id owned by another user or that does not exist
- **THEN** the system SHALL respond with HTTP 404 without revealing existence

### Requirement: Patching binds an entry to a task

A PATCH MAY carry a `taskId`: it SHALL be one of the user's tasks (foreign or unknown → HTTP 404) and SHALL bind the entry directly, taking precedence over `title` and `projectId`. Without a `taskId`, a given `title` (with an optional `projectId`, per "An omitted projectId keeps the project scope") SHALL be resolved again per "Title binds an entry to a Task", moving only the patched entry; an untitled entry follows the bare-title path.

#### Scenario: Retitle re-resolves the task

- **WHEN** an authenticated user patches an entry's title to a different value
- **THEN** the system SHALL re-resolve the title to a task and bind the entry to it

#### Scenario: Patch binds to an explicit taskId

- **WHEN** an authenticated user patches an entry with a `taskId` identifying one of their own tasks
- **THEN** the system SHALL bind the entry directly to that task and return the updated `TimeEntryDto`

#### Scenario: Sibling entries keep the original task

- **WHEN** an authenticated user patches one entry's title in a group that has other entries on the same linked task
- **THEN** only the patched entry SHALL move, and the remaining entries SHALL keep the original task and remote issue

#### Scenario: Untitled entry titled without a remote issue stays on the bare-title path

- **WHEN** an authenticated user patches an untitled entry (`taskId` null) with a title and no `taskId`
- **THEN** the system SHALL resolve the title with no current remote issue to keep and SHALL NOT invent a remote issue

#### Scenario: Moving the last entry away collects its previous task

- **WHEN** an authenticated user retitles or rebinds an entry that is the only entry of its task, so that it lands on a different task
- **THEN** the previous task SHALL be hard-deleted in the same transaction (`workspace-tasks`)

#### Scenario: Clearing the last entry's title collects its task

- **WHEN** an authenticated user patches the only entry of a task with `title` `null`
- **THEN** the entry SHALL become untitled and the previous task SHALL be hard-deleted in the same transaction (`workspace-tasks`)

### Requirement: An omitted projectId keeps the project scope

When a PATCH re-resolves the title, **omitting** `projectId` SHALL keep the entry's current project scope (its task's project, or none), and an explicit **`null`** SHALL move it to the project-less scope. An absent `projectId` SHALL NOT be read as `null`, so a title-only edit never moves the entry out of its project.

#### Scenario: Title-only edit preserves the current project scope

- **WHEN** an authenticated user patches an entry's `title` without including a `projectId` field, and the entry's current task belongs to a project
- **THEN** the system SHALL re-resolve the title within that same project scope and the entry SHALL keep its project association rather than moving to the no-project scope

#### Scenario: Explicit null moves the entry to the project-less scope

- **WHEN** an authenticated user patches an entry's `title` with an explicit `projectId` of `null`
- **THEN** the system SHALL resolve the title within the project-less scope and bind the entry to a project-less task

### Requirement: A retitle keeps the task's remote issue

When an entry that has a task is retitled without a `taskId`, the system SHALL find or create the task `(userId, new name, effective project, current remoteIssueId)`, keeping the remote issue, or keeping it unlinked when it was. It SHALL NOT use the most-recently-used tie-break, SHALL NOT bind to a twin with another remote issue, and SHALL NOT need a remote issue field in the body.

#### Scenario: Title-only edit preserves the current remote issue

- **WHEN** an authenticated user patches an entry's `title` without a `taskId`, and the entry's current task is linked to a remote issue
- **THEN** the system SHALL find-or-create the task of the new name in the current project scope with that same remote issue, and the updated entry SHALL still expose that remote issue reference

#### Scenario: Title-only edit of an unlinked task stays unlinked

- **WHEN** an authenticated user patches an entry's `title` without a `taskId`, and the entry's current task has no remote issue
- **THEN** the system SHALL resolve to the unlinked task of the new name in the current project scope and SHALL NOT bind the entry to a different remote-issue twin of that name

#### Scenario: Title-only edit does not steal a different remote issue via tie-break

- **WHEN** an authenticated user patches a linked entry's `title` to a name that already exists in the same project on a task with a **different** remote issue
- **THEN** the entry SHALL move to a find-or-create task carrying the **source** remote issue and SHALL NOT bind to the differently linked task

#### Scenario: Running free-form retitle preserves the remote issue

- **WHEN** the user commits a free-form new title on the running top-bar widget (title-only PATCH, no `taskId`)
- **THEN** the running time entry SHALL keep its current project and remote issue on the re-resolved task

### Requirement: A linked entry stays in its Tracker

A linked task's remote issue is in its Project's Tracker. When an entry is moved without a remote issue field, its remote issue SHALL be kept only while it stays in its Project or moves to another Project of the same Tracker; a move to a Project with another Tracker, a Local project or no Project SHALL target the unlinked task of that name in the target scope. This holds for entry patch and reassignment alike.

#### Scenario: Moving a linked entry to a Project of the same Tracker keeps the remote issue

- **WHEN** an authenticated user moves a linked entry to another of their Projects bound to the same Tracker
- **THEN** the target SHALL be the task of that name in that Project carrying the source remote issue

#### Scenario: Moving a linked entry out of its Tracker unlinks it

- **WHEN** an authenticated user moves a linked entry to a Project with another Tracker, to a Local project, or to no Project (`projectId` `null`)
- **THEN** the target SHALL be the unlinked task of that name in the target scope

#### Scenario: Retitle after the Project changed Tracker keeps the old link

- **WHEN** a linked entry whose Project has since been bound to another Tracker is retitled without a `projectId`
- **THEN** the target SHALL carry the entry's previous remote issue and Tracker as history

### Requirement: Read the running time entry

The system SHALL expose the authenticated user's current running time entry via `GET /api/time-entries/running`, returning the single running `TimeEntryDto` (`stoppedAt` null) or `null` when none is running. The response SHALL be scoped strictly to the authenticated user.

#### Scenario: Running time entry returned

- **WHEN** an authenticated user with a running time entry requests the running endpoint
- **THEN** the system SHALL return that entry's `TimeEntryDto`

#### Scenario: No running time entry

- **WHEN** an authenticated user with no running time entry requests the running endpoint
- **THEN** the system SHALL return `null`

### Requirement: Duration derived from timestamps

The system SHALL always derive a time entry's duration from `stoppedAt − startedAt`; a running time entry's elapsed time SHALL be computed against the current time. The system SHALL NOT store a separate duration column.

#### Scenario: Duration is computed, not stored

- **WHEN** a stopped entry is displayed
- **THEN** its duration SHALL be computed as `stoppedAt − startedAt` rather than read from a stored duration field

### Requirement: List time entries by instant range

`GET /api/time-entries` SHALL take required `from` and `to` ISO 8601 instants and return the user's entries whose `startedAt` lies in `[from, to)`, running ones included, newest first, as `TimeEntryDto`s with `taskId`, `taskName`, `projectId` and `projectName` (names present even when the parent is soft-deleted) and no client or tracker name. Missing or invalid bounds, or `from >= to`, SHALL be rejected with `{ messageKey, params }`. The server SHALL do no timezone logic; callers send instants.

#### Scenario: Entries in range returned newest first

- **WHEN** an authenticated user requests entries with a valid `from`/`to` window
- **THEN** the system SHALL return only their entries with `startedAt` in `[from, to)`, ordered by `startedAt` descending, each with task/project context and without a client name field

#### Scenario: Running time entry included

- **WHEN** the user has a running time entry whose `startedAt` is within the requested window
- **THEN** the response SHALL include it with `stoppedAt` `null`

#### Scenario: Invalid range rejected

- **WHEN** `from` or `to` is missing or not a valid instant, or `from` is not before `to`
- **THEN** the system SHALL reject the request with `{ messageKey, params }`

#### Scenario: Other users' entries never returned

- **WHEN** another user has entries within the requested window
- **THEN** those entries SHALL NOT appear in the response

### Requirement: Bulk-assign untitled entries to a task

`POST /api/time-entries/bulk-assign` SHALL take `{ ids, title, projectId? }` — a non-empty list of entry ids and a trimmed, non-empty, length-bounded title — and, in one transaction, resolve the title once and bind every listed entry to that task. Every entry MUST be the user's and currently untitled; otherwise the whole request SHALL fail (`{ messageKey, params }`, or HTTP 404 for foreign or unknown ids) and change nothing. The updated `TimeEntryDto`s SHALL be returned.

#### Scenario: Successful bulk assign

- **WHEN** an authenticated user submits their own untitled entry ids with a valid title
- **THEN** the system SHALL resolve the title to a task once and bind all listed entries to it in a single transaction, returning the updated entries

#### Scenario: Atomic failure leaves entries untouched

- **WHEN** any listed id is foreign, unknown, or references an entry that already has a task
- **THEN** the system SHALL reject the whole request and none of the listed entries SHALL be modified

#### Scenario: Empty title rejected

- **WHEN** the submitted title is empty or whitespace-only, or `ids` is empty
- **THEN** the system SHALL reject the request with `{ messageKey, params }`

### Requirement: Delete a time entry with task garbage collection

`DELETE /api/time-entries/[id]` SHALL delete the user's own entry and, in the same transaction, hard-delete its task when no other entry references it any more (garbage collection). A foreign or unknown id SHALL resolve to HTTP 404 without confirming existence. Success SHALL return no entry data.

#### Scenario: Delete an entry

- **WHEN** an authenticated user deletes their own time entry that shares its task with other entries
- **THEN** the entry SHALL be deleted and the task SHALL remain

#### Scenario: Deleting the task's last entry garbage-collects the task

- **WHEN** an authenticated user deletes an entry that is the only entry referencing its task
- **THEN** the entry and the task SHALL both be hard-deleted in one transaction

#### Scenario: Deleting an untitled entry

- **WHEN** an authenticated user deletes an entry with `taskId` `null`
- **THEN** the entry SHALL be deleted and no task SHALL be affected

#### Scenario: Foreign or unknown entry id

- **WHEN** an authenticated user deletes an entry id owned by another user or that does not exist
- **THEN** the system SHALL respond with HTTP 404 without revealing existence

### Requirement: Day-scoped reassignment of time entries to a task

`POST /api/time-entries/reassign` SHALL take `{ ids, name?, projectId?, remoteIssueId? }` (non-empty `ids`; `name` trimmed, bounded) and, in one transaction, find or create the target task once (per "Title binds an entry to a Task", scope per "Reassignment target follows field presence"), bind every listed entry to it, and hard-delete the source task if left empty. An omitted `name` keeps the name; other days' entries stay. Only this changes an entry's remote issue. Any foreign or unknown id SHALL fail the whole request with HTTP 404, changing nothing.

#### Scenario: Rename only the current day's entries

- **WHEN** a task is used on several days and the user reassigns just one day's entry ids with a new `name`
- **THEN** only those entries SHALL move to the find-or-create target task and the task's entries on other days SHALL remain on the original task

#### Scenario: Source task garbage-collected when emptied

- **WHEN** a reassignment moves the source task's last remaining entries away
- **THEN** the emptied source task SHALL be hard-deleted in the same transaction

#### Scenario: Atomic failure leaves entries untouched

- **WHEN** any listed id is foreign or unknown
- **THEN** the system SHALL reject the whole request with HTTP 404 and none of the listed entries SHALL be modified

### Requirement: Reassignment target follows field presence

The target scope SHALL start from the listed entries' current task. **Omitting** `projectId` SHALL keep its project, an explicit **`null`** SHALL target no project, and an id SHALL target that owned, non-deleted project. **Omitting** `remoteIssueId` SHALL keep its remote issue while the target stays in the task's Tracker ("A linked entry stays in its Tracker"), an explicit **`null`** SHALL target the unlinked task, and a value SHALL target the task carrying that issue. Unlinking SHALL make no remote request.

#### Scenario: Reassign keeps the source project and remote issue by default

- **WHEN** the user reassigns entries with a new `name` and omits both `projectId` and `remoteIssueId`
- **THEN** the target task SHALL be resolved within the source task's current project scope and with its current remote issue

#### Scenario: Day-scoped project change

- **WHEN** the user reassigns a day's entries with a `projectId` (or explicit `null`) and no `name`
- **THEN** the entries SHALL move to the find-or-create task of the same name in that project scope, with the same remote issue when that project has the task's Tracker and unlinked otherwise, leaving other days' entries on the original task

#### Scenario: Day-scoped remote issue unlink

- **WHEN** the user reassigns a day's entries with an explicit `null` `remoteIssueId`
- **THEN** the entries SHALL move to the find-or-create task of the same name and project with no remote issue, and no remote request SHALL be made

#### Scenario: Two remote issues under one name coexist

- **WHEN** one day's entries are reassigned to remote issue `4711` and another day's entries of the same name and project to `4899`
- **THEN** both target tasks SHALL exist and each day's group SHALL show its own remote issue

### Requirement: Reassignment derives the issue's Tracker on the server

When a `remoteIssueId` value is supplied, the server SHALL take the tracker from the target project's active tracker and SHALL NOT trust any client-supplied tracker identity. A project-less target, a local project, a missing or inactive tracker, or an unsupported `systemType` SHALL be rejected with `{ messageKey, params }`, moving nothing. A cached issue title from the client search MAY be stored for display, never trusted as the issue's identity.

#### Scenario: Link rejected for local project

- **WHEN** the user supplies a `remoteIssueId` value for entries whose target project has no active tracker
- **THEN** the system SHALL reject the request with `{ messageKey, params }` and move no entry

#### Scenario: Day-scoped remote issue link

- **WHEN** the user reassigns a day's entries with a `remoteIssueId` value while the same task has entries on other days
- **THEN** only those entries SHALL move to the find-or-create task carrying that remote issue, with its Tracker and cached title derived server-side, and the other days' entries SHALL keep the previous remote issue

### Requirement: Timer view feed API

`GET /api/time-entries/feed` SHALL return `{ entries, hasMore, nextBefore }`: entries shaped as in "List time entries by instant range"; `hasMore` true when an entry exists on a local day older than the oldest returned; `nextBefore` the next-page cursor or `null`. Day boundaries SHALL use the user's stored timezone and start each day at its first local instant (`workspace-settings`), also on a day without a midnight or with two. `before` and `from` SHALL be mutually exclusive; both together, or a malformed or offset-less value, SHALL be rejected with `422` `{ messageKey, params }`. The timer view SHALL load only through the feed.

#### Scenario: Both cursors rejected

- **WHEN** the client sends both `before` and `from`
- **THEN** the system SHALL reject the request with `422` and a `{ messageKey, params }` body

#### Scenario: Malformed range start rejected

- **WHEN** the client sends `from` that is not an ISO datetime with offset
- **THEN** the system SHALL reject the request with `422` and a `{ messageKey, params }` body

#### Scenario: Feed uses stored timezone then UTC

- **WHEN** the user has a stored timezone `Europe/Warsaw`
- **THEN** activity-day counts and day boundaries SHALL use that timezone; for a user migrated without a prior choice the stored value is `UTC`, so the feed SHALL use `UTC`

#### Scenario: Other users never included

- **WHEN** another user has entries that would fall in the window
- **THEN** those entries SHALL NOT appear in the feed

#### Scenario: Unauthenticated rejected

- **WHEN** an unauthenticated client requests the feed
- **THEN** the system SHALL reject the request per shared authentication conventions

### Requirement: Feed pages by seven activity days

Without `before` or `from`, the feed SHALL return every entry on the user's newest **7** distinct local days that have entries, newest first, starting from the newest entry rather than today, so future-dated entries count and old history is still found. With `before`, it SHALL return the next 7 such days strictly older than the cursor. Empty days SHALL NOT use a slot. A user with no entries SHALL get `{ entries: [], hasMore: false, nextBefore: null }`.

#### Scenario: Initial feed returns newest seven activity days

- **WHEN** an authenticated user with entries on ten distinct local days requests the feed without `before` or `from`
- **THEN** the system SHALL return only the entries of the newest seven of those days, `hasMore` true, and a `nextBefore` equal to the local start of the oldest returned day

#### Scenario: Initial feed skips calendar gaps

- **WHEN** the user's newest entries lie 60 days in the past and nothing was tracked since
- **THEN** the initial feed SHALL return the newest seven activity days from that older period and SHALL NOT return an empty list

#### Scenario: Initial feed with fewer than seven activity days

- **WHEN** the user has entries on only three distinct local days
- **THEN** the initial feed SHALL return all of them with `hasMore` false and `nextBefore` null

#### Scenario: Never tracked returns empty feed

- **WHEN** the user has no time entries
- **THEN** the initial feed SHALL return empty `entries`, `hasMore` false, and `nextBefore` null

#### Scenario: Load more returns seven activity days

- **WHEN** the client requests the feed with a valid `before` cursor after a page that left older activity days
- **THEN** the system SHALL return entries for up to seven older distinct local days with entries, skipping empty calendar gaps, and set `hasMore` false when no older activity day remains

#### Scenario: Load more with no older history

- **WHEN** the client requests the next page but no older activity days exist
- **THEN** the system SHALL return empty `entries` (or an equivalent no-op page) with `hasMore` false

### Requirement: Feed range refresh

With `from`, the feed SHALL return every entry of the user started at or after `from`, with no upper bound, newest first, so a client can reload its whole window in one request. `hasMore` and `nextBefore` SHALL describe history older than the oldest returned day, as for pages. With nothing at or after `from`, `hasMore` SHALL say whether older entries exist, and `nextBefore` SHALL then be `from`'s local day start.

#### Scenario: Range refresh returns the whole loaded window

- **WHEN** the client requests the feed with `from` set to the local start of a day 20 activity days back
- **THEN** the system SHALL return every entry started at or after `from` in one response, with `hasMore` / `nextBefore` describing history older than the oldest returned day

#### Scenario: Range refresh with nothing in range

- **WHEN** the client requests the feed with `from` after the user's newest entry, and older entries exist
- **THEN** the system SHALL return empty `entries`, `hasMore` true, and `nextBefore` equal to `from`'s local day start
