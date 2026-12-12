# workspace-trackers

## Purpose

How users manage trackers — named connections to an OpenProject or Redmine instance — through list, create, edit and soft-delete: the API key kept only in the browser, the direct-browser capability that decides whether the extension is needed, and the rounding rule used for export.

## Requirements

### Requirement: List own trackers

The system SHALL show the authenticated user only their own non-deleted trackers, ordered by name, via `GET /api/trackers`. The list SHALL exclude any tracker whose `deletedAt` is set and any tracker belonging to another user. Each tracker DTO SHALL include non-secret connection fields (`id`, `name`, `systemType`, `baseUrl`, `directBrowserAccess`, `roundingRule`, timestamps) and SHALL never include an API key or required-field defaults.

#### Scenario: User sees only their own trackers

- **WHEN** an authenticated user requests their trackers
- **THEN** the response SHALL contain only trackers where `userId` equals the user's id and `deletedAt` is null, ordered by name

#### Scenario: Soft-deleted trackers are excluded

- **WHEN** an authenticated user has a soft-deleted tracker
- **THEN** that tracker SHALL NOT appear in the list

#### Scenario: Empty state

- **WHEN** an authenticated user has no trackers
- **THEN** the Trackers page SHALL render a dedicated empty state with a create call-to-action instead of an empty table

#### Scenario: A failed load says so and offers a retry

- **WHEN** the tracker list fails to load
- **THEN** the Trackers page SHALL show the failure with a retry action instead of the empty state, and a successful retry SHALL show the list

#### Scenario: Response never exposes a credential

- **WHEN** a user lists or reads a tracker
- **THEN** the response DTO SHALL contain no credential or secret field

#### Scenario: Response never includes required-field defaults

- **WHEN** a user lists or reads a tracker
- **THEN** the response DTO SHALL contain no `requiredFieldDefaults` field

### Requirement: Create a tracker

`POST /api/trackers` SHALL create a tracker from a `name`, `systemType` (`redmine` or `openproject`), `baseUrl`, `roundingRule` and a boolean `directBrowserAccess` defaulting to `true`. The form SHALL show it as a **Direct browser access** checkbox with visible help saying that, if the tracker blocks it, turning it off uses the browser extension. Saving `false` SHALL NOT require an installed extension. No secret SHALL ever be stored.

#### Scenario: Direct browser access defaults to true

- **WHEN** a user submits a tracker without `directBrowserAccess`
- **THEN** the system SHALL persist `directBrowserAccess` as `true`

#### Scenario: Successful creation

- **WHEN** an authenticated user submits valid unique connection fields
- **THEN** the tracker SHALL be created for that user and returned without a secret

#### Scenario: Empty name rejected

- **WHEN** the name is empty or whitespace-only
- **THEN** validation SHALL reject it and show an inline field error

#### Scenario: Duplicate name rejected

- **WHEN** the name duplicates another active tracker owned by the user
- **THEN** creation SHALL fail with `error.trackerNameDuplicate`

#### Scenario: Archived name reuse

- **WHEN** the name matches only a soft-deleted tracker
- **THEN** creation SHALL be allowed

#### Scenario: Invalid base URL rejected

- **WHEN** the base URL is invalid
- **THEN** validation SHALL reject it and persist nothing

#### Scenario: Unsupported system type rejected

- **WHEN** the system type is unsupported
- **THEN** validation SHALL reject it and persist nothing

#### Scenario: Secret is not accepted as a stored field

- **WHEN** a request includes a credential field for persistence
- **THEN** the server SHALL reject or ignore it and never persist it

#### Scenario: Required-field defaults are not accepted as a stored field

- **WHEN** a request includes `requiredFieldDefaults`
- **THEN** the server SHALL reject or ignore it and never persist it

#### Scenario: Extension selection round-trips without installation

- **WHEN** a user creates or edits a tracker with `directBrowserAccess: false` on a device without the extension
- **THEN** the setting SHALL persist while future remote operations require extension setup

#### Scenario: Non-boolean direct browser access rejected

- **WHEN** a request submits a non-boolean `directBrowserAccess` value
- **THEN** validation SHALL reject it and persist nothing

#### Scenario: Mobile user can allow direct browser access

- **WHEN** a mobile or PWA user configures a tracker reachable by the device and allowed by the tracker's CORS policy
- **THEN** the user SHALL be able to save and use `directBrowserAccess: true`

#### Scenario: Help is available without a pointer

- **WHEN** the tracker form shows the direct-browser checkbox
- **THEN** the localized explanation SHALL be visible as help text under it, not only in a tooltip, and the checkbox SHALL reference it through `aria-describedby`

### Requirement: Edit a tracker

`PATCH /api/trackers/[id]` SHALL update the user's own tracker, validating provided fields as on creation. Changing any field, including `systemType`, `baseUrl` or `directBrowserAccess`, SHALL keep the tracker's identity and its tasks' remote issue references, with no remote validation, cleanup or migration; a capability change affects only future remote requests. The updated tracker SHALL be returned and its row SHALL reflect the change.

#### Scenario: Successful edit

- **WHEN** an authenticated user submits valid changes for their own tracker
- **THEN** the system SHALL persist the updated values, return the same tracker id, and leave Task references linked without remote validation

#### Scenario: Rename to a duplicate rejected

- **WHEN** the new name matches another non-deleted tracker of the same user
- **THEN** the system SHALL reject the request with `messageKey: 'error.trackerNameDuplicate'` rendered inline

#### Scenario: Change tracker identity fields

- **WHEN** a user changes the existing tracker's system type or normalized base URL
- **THEN** the system SHALL assume referenced issue IDs remain valid and SHALL retain their cached titles without validation, cleanup, or migration prompts

#### Scenario: Change direct connection capability

- **WHEN** a user changes `directBrowserAccess`
- **THEN** projects, tasks, remote issue references, time entries, completed export records, and archived or deprecated records SHALL remain unchanged

### Requirement: Soft-delete a tracker

`DELETE /api/trackers/[id]` SHALL soft-delete the user's tracker (set `deletedAt`, never hard-delete) after a confirmation, even when projects still reference it. Those projects SHALL keep their `trackerId`, and linking and export SHALL treat the tracker as inactive. Task remote issue references SHALL stay as history with their cached ids and titles, and a later tracker SHALL NOT take them over. The client SHALL clear the browser-held secret for that tracker.

#### Scenario: Successful soft delete with projects attached

- **WHEN** an authenticated user confirms deletion of their own tracker that still has projects pointing at it
- **THEN** the system SHALL set `deletedAt`, retain the database row and project FKs, the tracker SHALL disappear from the active list, Task references SHALL remain, and a success Toast SHALL be shown

#### Scenario: Deletion requires confirmation

- **WHEN** the user activates the delete action
- **THEN** a confirm dialog SHALL be shown and no deletion SHALL occur until the user confirms

#### Scenario: Confirmation states the consequences

- **WHEN** the delete confirmation is shown
- **THEN** it SHALL name the tracker, say that its browser-held secret is removed and that its projects and time entries stay while linking and export to it stop, and offer a named delete action and a cancel action

#### Scenario: Browser secret cleared on delete

- **WHEN** a tracker is soft-deleted
- **THEN** the client SHALL clear the browser-held secret associated with that tracker id

#### Scenario: Use a reference after tracker removal

- **WHEN** a Task reference points to a deleted tracker
- **THEN** the system SHALL expose its cached issue ID and title but SHALL NOT query the remote system or generate an issue URL

#### Scenario: Configure again after removal

- **WHEN** the user creates a new active tracker after the prior tracker was removed
- **THEN** the system SHALL NOT automatically rebind old Task references to the new tracker

### Requirement: Client-side credentials are never persisted server-side

The API key SHALL be entered and kept only in the user's browser, keyed by tracker id and available after reload, and SHALL never be stored on or sent to the server. With direct browser access it SHALL go only to the tracker's origin; when the extension is required it SHALL pass transiently through the approved extension to the approved Tracker URL, which SHALL NOT persist it.

#### Scenario: Browser retains the secret across sessions

- **WHEN** a user enters an API key for a tracker
- **THEN** it SHALL remain browser-held and SHALL NOT be persisted on the server

#### Scenario: Changing direct browser access keeps the secret in the browser

- **WHEN** a user changes `directBrowserAccess`
- **THEN** the existing browser-held secret SHALL remain the credential source and SHALL NOT migrate to extension or server storage

### Requirement: Every Tracker call needs the browser's API key

Every call to a tracker, with direct browser access or through the extension, SHALL first look up the tracker's API key in this browser. Without one the call SHALL fail with one translated error that says to enter the key in the tracker's settings, the same on every page (Remote Sync, issue search, the Project form, Import, the Monthly timesheet, the Client report), before anything reaches the tracker or the extension. The call SHALL then go the way `directBrowserAccess` says, with no fallback (`remote-browser-extension`).

#### Scenario: No API key in this browser

- **WHEN** a page calls a tracker for which this browser holds no API key
- **THEN** the call SHALL fail with the missing-key error without contacting the tracker or the extension

#### Scenario: Key entered while a page is open

- **WHEN** the user enters the API key after a call failed for want of it
- **THEN** the next call from the open page SHALL use the key without a reload

### Requirement: Accessible, tokenized Trackers UI

The Trackers page SHALL meet WCAG 2.1 AA: labelled fields, accessible and keyboard-operable create/edit and confirm dialogs, and invalid fields exposing `aria-invalid` with an associated error. Colors SHALL come from theme tokens, never inline colors, and all strings SHALL exist in `en` and `pl` in parity. One create/edit form SHALL hold the name, every connection field and the browser-only secret input.

#### Scenario: Inline field error is accessible

- **WHEN** a field validation error is shown
- **THEN** the field SHALL expose `aria-invalid` and reference the error via `aria-describedby`

#### Scenario: Strings localized in parity

- **WHEN** new user-facing tracker strings are added
- **THEN** they SHALL exist in both `en.json` and `pl.json` with matching keys

#### Scenario: Form fields in order

- **WHEN** the create or edit form opens
- **THEN** its fields SHALL follow the order name, system type, base URL, API key, direct-browser checkbox, rounding rule, in reading and tab order

### Requirement: Client-side validation of the tracker form

The tracker create/edit form SHALL validate input client-side with the same schema the server uses before any request is sent. A validation failure SHALL show the translated `messageKey` inline under the field and SHALL prevent the request. The server SHALL stay authoritative; its field errors (e.g. `error.trackerNameDuplicate`) SHALL still render inline under the field.

#### Scenario: Empty name blocked client-side

- **WHEN** the user submits the tracker form with an empty or whitespace-only name
- **THEN** the form SHALL show the required-name messageKey inline and SHALL NOT send a request

#### Scenario: Server-only duplicate error still shown inline

- **WHEN** the submitted name passes client-side validation but the server rejects it as a duplicate
- **THEN** the `error.trackerNameDuplicate` message SHALL render inline under the name field

### Requirement: Nearest-increment rounding rules on trackers

A tracker's `roundingRule` SHALL be one of `none`, `up_15m`, `up_30m`, `up_1h`, `nearest_15m`, `nearest_30m`, `nearest_1h`. `nearest_*` SHALL round a summed duration to the closest multiple of its increment, **up** at exactly half; `up_*` SHALL round up to the next multiple; `none` SHALL pass the total through. Rounding SHALL be a pure transformation applied once at export, never altering stored entries. The form SHALL offer every rule with an `en`/`pl` label.

#### Scenario: Nearest rule rounds down below the midpoint

- **WHEN** a selected total of 1 hour 3 minutes is rounded under `nearest_15m`
- **THEN** the result SHALL be 1 hour 0 minutes

#### Scenario: Exact midpoint rounds up

- **WHEN** a selected total of 1 hour 7 minutes 30 seconds is rounded under `nearest_15m`
- **THEN** the result SHALL be 1 hour 15 minutes

#### Scenario: Unsupported rounding rule is rejected

- **WHEN** a user saves a tracker with a `roundingRule` outside the accepted set
- **THEN** the system SHALL reject the request with a `{ messageKey, params }` validation error and persist nothing

#### Scenario: The form says rounding affects export only

- **WHEN** the tracker form shows the rounding rule select
- **THEN** visible help text SHALL say that the rule applies only to export and does not change local time entries

### Requirement: Rounding never reduces a non-zero duration to zero

For any increment-based rounding rule, a total greater than `0` SHALL never round to `0`; when the rounded result would be `0`, the system SHALL return exactly one increment instead. A total of exactly `0` SHALL still round to `0` so that a task with no selected entries remains excluded from export.

#### Scenario: Short duration is lifted to one increment

- **WHEN** a selected total of 4 minutes is rounded under `nearest_15m`
- **THEN** the result SHALL be 15 minutes rather than 0, so the task remains exportable

#### Scenario: Empty selection stays zero

- **WHEN** the selected total is `0` under any rounding rule
- **THEN** the result SHALL be `0` and the task SHALL remain excluded from export

#### Scenario: Passthrough rule is unaffected

- **WHEN** a total of 4 minutes is rounded under `none`
- **THEN** the result SHALL be 4 minutes

### Requirement: Trackers page exposes the import-history action

Each tracker row SHALL offer an "Import history" action beside edit and delete — a labelled, keyboard-operable control with a tooltip — opening the import dialog (`remote-log-import`) for that tracker, for every supported `systemType`, with or without direct browser access. Without a stored browser secret it SHALL be disabled, its accessible name and tooltip a translated hint to enter the secret in the tracker form first. Strings SHALL have `en`/`pl` parity.

#### Scenario: Action opens the dialog

- **WHEN** the user activates Import history on a tracker whose secret is stored in the browser
- **THEN** the import dialog SHALL open for that tracker

#### Scenario: No secret disables the action

- **WHEN** a tracker has no stored secret
- **THEN** the action SHALL be disabled with the translated hint as its tooltip and accessible name

#### Scenario: Row actions remain siblings

- **WHEN** a tracker row renders edit, import, and delete
- **THEN** the three controls SHALL be sibling buttons, none nested inside another interactive element

### Requirement: Trackers page rows show how each tracker connects

Each row of the Trackers page SHALL show the tracker's name, system type, base URL and connection mode: a tracker with `directBrowserAccess: true` connects directly from the browser, one with `false` connects through the extension. The mode SHALL be stated in text, not by color or icon alone. At or above the `lg` breakpoint the base URL and the mode SHALL each have a column, "Tracker URL" and "Access"; below it those columns SHALL be left out, the base URL becoming a smaller line under the name that links to the tracker in a new tab, in the primary color as in its column (muted below the `sm` breakpoint), and the mode a muted line in text under the system type, captioned "Tracker type" over "Access".

#### Scenario: Direct tracker

- **WHEN** the user views a tracker with `directBrowserAccess: true`
- **THEN** its row SHALL show its system type, base URL and a translated direct-connection label

#### Scenario: Below the lg breakpoint

- **WHEN** the user views a tracker at `https://redmine.example.com` with `directBrowserAccess: true` below the `lg` breakpoint
- **THEN** its name cell SHALL show `redmine.example.com` under the name as a link to the tracker, and its system type cell "Direct browser access" under the type, without an icon

#### Scenario: Extension tracker

- **WHEN** the user views a tracker with `directBrowserAccess: false`
- **THEN** its row SHALL show a translated label saying that it connects through the extension

### Requirement: Trackers rows below the sm breakpoint

Below the `sm` breakpoint each row of the Trackers page SHALL be one cell, without the Tracker type, Access and actions columns: the name, wrapping to a second line before it is truncated; under it a muted line of the system type and the mode, the mode with its icon, joined by a " · " that a wrap drops; the base URL link; then a last line with Import history at its start and edit and delete at its end.

#### Scenario: A tracker below the sm breakpoint

- **WHEN** the user views a Redmine tracker named "Acme" at `https://redmine.example.com` with `directBrowserAccess: true` below the `sm` breakpoint
- **THEN** its row SHALL show "Acme", then "Redmine · Direct browser access", then `redmine.example.com` as a link to the tracker, then Import history, edit and delete on one line

#### Scenario: The type and the mode wrap without a separator

- **WHEN** below the `sm` breakpoint a tracker's system type and mode do not fit on one line
- **THEN** the mode SHALL move whole to the next line, without the " · "

### Requirement: The API key field explains and reveals the secret

The tracker form's API key field SHALL carry visible help text, not a placeholder, saying that the secret stays in this browser and never reaches the server. A toggle button in the field SHALL show the secret as plain text and mask it again, with a translated accessible name and its state exposed through `aria-pressed`. The field SHALL be masked each time the form opens.

#### Scenario: The form states where the secret is kept

- **WHEN** the tracker form shows the API key field, empty or filled
- **THEN** visible help text SHALL say that the secret stays in this browser and never reaches the server

#### Scenario: The secret can be shown to check it

- **WHEN** the user activates the toggle button in the API key field and later activates it again
- **THEN** the secret SHALL show as plain text after the first activation and be masked after the second, with `aria-pressed` following that state

#### Scenario: Masked on every open

- **WHEN** the user revealed the secret, closed the form and opens it again
- **THEN** the field SHALL be masked
