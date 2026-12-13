# remote-browser-extension

## Purpose

Allow approved Time Tracker Apps to execute bounded tracker operations through the user's desktop browser network while preserving Tracker URL control, credentials, and safe export outcomes.

## Requirements

### Requirement: Desktop extension works without publication

The extension SHALL support unpacked installation in desktop Chrome and Edge and use with an explicitly approved local OSI origin without a public domain or store listing. It SHALL execute on-demand tracker requests from its privileged background context, including against trackers that supply no Time Tracker App CORS permission. It SHALL NOT require a native companion or server relay.

#### Scenario: Local installation and tracker access

- **WHEN** a user loads the built extension unpacked, approves their local Time Tracker App and tracker, and invokes a supported operation
- **THEN** the operation SHALL execute using the desktop's network and return its neutral result without requiring tracker CORS headers

#### Scenario: Network access remains required

- **WHEN** the tracker is unreachable through the user's current network
- **THEN** the operation SHALL report a translated connection failure rather than claiming to bypass network or certificate restrictions

### Requirement: Explicit Time Tracker App and Tracker URL approvals

The extension SHALL require approval in its own UI for an exact Time Tracker App origin and for each Tracker URL (provider, origin, normalized base path) under it; browser host permission alone SHALL NOT authorize anything. Approvals SHALL be reviewable and revocable, and missing or denied permission SHALL block network execution. Non-loopback Time Tracker Apps SHALL require HTTPS; explicitly approved HTTP loopback origins are allowed for development.

#### Scenario: Approval is scoped to the requesting Time Tracker App

- **WHEN** a Tracker URL is approved for one OSI origin and a different Time Tracker App requests access
- **THEN** the extension SHALL reject the request without contacting the tracker

#### Scenario: Ports and paths do not inherit authorization

- **WHEN** a request uses a different Time Tracker App port or an unapproved tracker provider, origin, or base path
- **THEN** the extension SHALL require a matching approval and SHALL NOT infer authorization from broader browser permissions

#### Scenario: Permission denied or revoked

- **WHEN** the user denies a permission request or revokes an existing grant
- **THEN** subsequent operations and subsequent network steps of in-flight operations SHALL be blocked, and the UI SHALL explain how to restore access without changing saved tracker mode

### Requirement: Validated versioned operation bridge

The boundary between the Time Tracker App and the extension SHALL expose only the nine neutral operations and the credential-free handshake and suggestion. Messages SHALL be validated, tied to the sending document and a request id, and bounded in size and lifetime. The extension SHALL verify the real sender context, Time Tracker App origin and top-level frame, never a page-supplied origin. Unsupported versions or operations, malformed input or unsolicited replies SHALL NOT cause remote execution or false success.

#### Scenario: Compatible operation

- **WHEN** an approved document and extension agree on the protocol version and required capability
- **THEN** a validated operation SHALL return only the corresponding validated neutral result or safe error to that document

#### Scenario: Incompatible versions

- **WHEN** the installed extension cannot support the Time Tracker App's protocol version or requested operation
- **THEN** the Time Tracker App SHALL display an incompatibility/update state without transmitting the tracker secret or invoking the operation

#### Scenario: Operation the extension does not advertise

- **WHEN** a page asks for an operation missing from the handshake's `supportedOperations`
- **THEN** it SHALL fail with the same incompatibility error on every page (Remote Sync, issue search, the Project form, Import), without sending the operation or the API key

#### Scenario: Forged or malformed request

- **WHEN** a request originates from an unapproved document/frame, supplies an unsupported operation, or fails input validation
- **THEN** the extension SHALL reject it before any tracker request

#### Scenario: Late or unrelated reply

- **WHEN** a reply belongs to another document, an expired request, or a different operation
- **THEN** the Time Tracker App SHALL discard it rather than settling an unrelated request

#### Scenario: Suggestion never carries a secret

- **WHEN** the Time Tracker App sends a Tracker URL suggestion
- **THEN** the message SHALL contain no tracker secret, and the extension SHALL reject a message that carries any field beyond its schema

### Requirement: Bridge carries the catalog operation and scoped search inputs

The bridge SHALL carry the catalog operation, advertised in the handshake's `supportedOperations`. Title search and exact lookup SHALL take `{ query or issueId, scope? }` with scope `{ remoteProjectId }`; lookup returns the nullable `{ result, inScope }`. Without it the Time Tracker App SHALL NOT offer the remote project select for an extension tracker and SHALL show the incompatibility error instead; an extension rejecting a scoped input SHALL be the incompatibility state, never an unscoped retry. A scope SHALL NOT change the approved Tracker URL.

#### Scenario: Catalog through the extension

- **WHEN** an approved document requests the catalog operation from an extension that advertises it
- **THEN** the extension SHALL execute the provider's catalog fetch and return only the validated neutral project list

#### Scenario: Scoped search through the extension

- **WHEN** an approved document sends a title search with a scope
- **THEN** the extension SHALL forward the scope to the same provider implementation and return the scoped neutral results

#### Scenario: Older extension lacks the catalog

- **WHEN** the handshake's `supportedOperations` omits the catalog operation
- **THEN** the Project form SHALL show the incompatibility error in place of the remote project select and SHALL NOT send the operation

#### Scenario: Older extension rejects the widened input

- **WHEN** the installed extension fails validation of a scoped search input
- **THEN** the Time Tracker App SHALL surface the incompatibility/update state and SHALL NOT retry the search without the scope

#### Scenario: Scope does not widen approvals

- **WHEN** a scoped request targets a tracker origin
- **THEN** the extension SHALL enforce the same origin approval as for an unscoped request and SHALL NOT treat the scope as a new Tracker URL

### Requirement: Tracker network confinement

Every extension tracker request SHALL be built by the bundled provider code and confined to the approved Tracker URL, including paths taken from tracker responses. Arbitrary URL, method or header instructions, URL credentials, unsupported schemes, fragments, backslashes, encoded path separators, dot segments and paths outside the base path SHALL be rejected, and redirects not followed. Only provider-supplied auth SHALL be sent: no ambient cookies, never OSI session credentials. Duration, response size and concurrency SHALL be bounded.

#### Scenario: Response-derived URL escapes the Tracker URL

- **WHEN** a tracker response supplies a pagination or metadata URL outside the approved origin or base path
- **THEN** the extension SHALL stop before contacting that URL or forwarding credentials

#### Scenario: Redirect response

- **WHEN** an approved tracker URL responds with a redirect, including a same-origin redirect
- **THEN** the extension SHALL fail the request without following the redirect or sending credentials to its target

#### Scenario: Resource limits exceeded

- **WHEN** an operation exceeds its declared resource limits
- **THEN** it SHALL terminate with a safe error without returning a partial response as a complete success

### Requirement: Availability is device-local and never a fallback

The web app SHALL pick the transport from the tracker's `directBrowserAccess`: `true` means direct execution, `false` requires the extension. It SHALL NOT fall back to another transport, run extension-required actions on the server, or rewrite tracker settings because of this device's extension state. Without the extension, local time tracking SHALL keep working. Operation failures SHALL show where the operation runs, though setup checks are centralized.

#### Scenario: Direct browser access is allowed

- **WHEN** a remote operation uses a tracker with `directBrowserAccess: true`
- **THEN** the web app SHALL use direct browser execution regardless of extension availability

#### Scenario: Unsupported device or absent extension

- **WHEN** a remote operation uses a tracker with `directBrowserAccess: false` and the device cannot establish the extension bridge
- **THEN** the operation SHALL be unavailable with setup feedback while local time entry actions and tracker configuration remain usable

#### Scenario: Attempted server fallback

- **WHEN** the selected transport fails or is unavailable
- **THEN** the system SHALL report the failure without retrying the operation through direct browser, extension, or server execution

#### Scenario: Installation becomes available

- **WHEN** the user installs or enables the extension and refreshes or rechecks the Time Tracker App
- **THEN** availability SHALL be reevaluated without requiring the saved tracker to be recreated

### Requirement: Ambiguous creates are never automatically replayed

If a creation's result is lost after dispatch, the outcome SHALL be unknown, not proof that nothing was created, and the creation SHALL NOT be resent automatically after a timeout, disconnection, closed document or worker restart. The task becomes an Unverified Export, and exporting it again SHALL first warn that it may duplicate a remote log ("An Unverified Export is matched or exported again" in `remote-sync-export`). A known remote log id SHALL go through local finalization or replay without recreating the remote log.

#### Scenario: Tracker creates but response is lost

- **WHEN** a tracker accepts a time entry but the extension connection closes before delivering the result
- **THEN** no automatic second create SHALL occur and the task's row SHALL be an Unverified Export, saying that the remote log may already exist

#### Scenario: Failure before dispatch

- **WHEN** validation or approval fails before any remote create is dispatched and the Time Tracker App receives that definitive failure
- **THEN** the system SHALL report a definite failure rather than a successful or uncertain export

#### Scenario: Known remote success and local finalization failure

- **WHEN** the web app receives a remote log ID but local finalization fails
- **THEN** the known ID SHALL be kept and finalized when the day opens again ("A known remote log id is recorded when the day opens" in `remote-sync-export`), and the remote log SHALL NOT be recreated

### Requirement: Extension setup is localized and accessible

Extension-owned setup/approval/revocation UI and web integration feedback SHALL support English and Polish with matching catalog keys, labeled controls, keyboard operation, and accessible error/status announcements. The extension SHALL persist only non-secret approvals, pending Tracker URL suggestions and preferences. It SHALL keep activity records per Tracker URL only for the browser session, and SHALL NOT persist operation credentials or tracker response bodies.

#### Scenario: Manage approvals using a keyboard

- **WHEN** a user configures or revokes a Tracker URL without a pointer
- **THEN** every action SHALL be keyboard reachable and its result SHALL be accessibly announced in the selected language

#### Scenario: Reload extension settings

- **WHEN** extension settings are reopened after an operation
- **THEN** approvals/preferences SHALL remain available and no operation secret or tracker response body SHALL be present in extension storage

#### Scenario: Activity does not outlive the session

- **WHEN** the browser restarts after tracker operations ran through the extension
- **THEN** persistent extension storage SHALL contain no activity record, and pending suggestions SHALL remain

### Requirement: Sidebar communicates extension readiness

The sidebar SHALL show a compact extension-status row right below the user menu, outside navigation, aggregating active trackers and this device's extension: neutral when no active tracker needs the extension; red when it is needed but unavailable or incompatible, or this Time Tracker App is not approved; orange when those are fine but an extension-required Tracker URL is not approved; green when all is valid. Direct-capable trackers SHALL NOT lower the state.

#### Scenario: Extension is not required

- **WHEN** no active tracker has `directBrowserAccess: false`
- **THEN** the indicator SHALL show a neutral state saying that the extension is not required, even if no extension is installed

#### Scenario: Required extension or Time Tracker App approval is invalid

- **WHEN** at least one active tracker requires the extension and the bridge is unavailable or incompatible, or the current Time Tracker App is not approved
- **THEN** the indicator SHALL show the red invalid state

#### Scenario: Required tracker approval is missing

- **WHEN** the extension and Time Tracker App approval are valid but at least one extension-required Tracker URL is not approved
- **THEN** the indicator SHALL show the orange partially configured state

#### Scenario: Required setup is complete

- **WHEN** the extension and Time Tracker App are valid and every extension-required Tracker URL is approved
- **THEN** the indicator SHALL show the green ready state

### Requirement: Extension status details are accessible and informative

The status row SHALL open a localized popover titled "Browser extension" on hover, focus, click or tap, separating the extension connection and compatibility, this Time Tracker App's approval, and each tracker, extension-required ones first, each with a caption saying how it is reached and, once the extension is connected, a required tracker's approval. Approving stays in the extension's UI; with a ready connection an unapproved required tracker SHALL offer to send a suggestion and report the result. The collapsed sidebar SHALL keep a clear icon and status.

#### Scenario: Inspect status with keyboard

- **WHEN** a keyboard user focuses or activates the status row
- **THEN** the popover SHALL open, remain keyboard operable, and expose its status meaning without relying on color alone

#### Scenario: Extension not needed is said once

- **WHEN** no active tracker requires the extension and the popover opens
- **THEN** it SHALL state once, as plain text, "Not required for your trackers.", and each tracker row SHALL show the tracker with only its "Direct browser access" caption

#### Scenario: Each tracker says how it is reached

- **WHEN** the popover lists a direct-capable tracker and one that requires the extension
- **THEN** the first SHALL carry the caption "Direct browser access" and the second "Needs the extension", in the warning tone while the extension is unavailable, and only once the extension is connected SHALL the second also show its approval under its name

#### Scenario: Inspect status on touch

- **WHEN** a touch user taps the status row
- **THEN** the same tracker approval details SHALL be available without hover

#### Scenario: Direct-capable tracker lacks optional approval

- **WHEN** a direct-capable Tracker URL is not extension-approved
- **THEN** it SHALL NOT change the aggregate indicator from neutral or green to orange or red

#### Scenario: Request approval from the popover

- **WHEN** the user activates the request action on an unapproved, extension-required tracker
- **THEN** the Time Tracker App SHALL send a suggestion for that tracker's provider and base URL, and SHALL tell the user to finish the approval in the extension

#### Scenario: Suggestion finds it already approved

- **WHEN** the extension answers that the Tracker URL is already approved
- **THEN** the Time Tracker App SHALL recheck readiness instead of telling the user to open the extension

#### Scenario: Suggestion rejected

- **WHEN** the extension rejects the suggestion
- **THEN** the popover SHALL show the translated error and SHALL NOT change the tracker's approval status

#### Scenario: No request without a ready connection

- **WHEN** the extension is unavailable, incompatible, or the current Time Tracker App is not approved
- **THEN** the popover SHALL NOT offer the request action

### Requirement: Extension status details follow the sidebar

From the desktop sidebar (at `lg` and above) the status popover SHALL open beside the sidebar, past its edge, each tracker's caption trailing its name. From the drawer (below `lg`) it SHALL open above the status row inside the drawer, as wide as the footer's controls, each tracker's caption under its name; under a coarse pointer it SHALL end above the footer's top divider, as the account menu does (`ui-shell`).

#### Scenario: Details beside the desktop sidebar

- **WHEN** the user opens the status popover from the sidebar at `lg` or above
- **THEN** it SHALL open beside the sidebar, past its edge, with each tracker's caption at the end of its name's line, wrapping under the name only when both do not fit

#### Scenario: Details in the drawer

- **WHEN** the user opens the status popover from the drawer below `lg`
- **THEN** it SHALL open above the status row, as wide as the footer's controls and inside the drawer, with each tracker's caption on its own line under the name

#### Scenario: Details clear the footer's divider on touch

- **WHEN**, under a coarse pointer, the user taps the status row in the drawer
- **THEN** the popover SHALL end above the footer's top divider instead of covering it

### Requirement: Proactive extension checks have one home

The sidebar SHALL be the single proactive extension setup and Tracker URL approval status surface. Tracker create/edit and remote-issue selection surfaces SHALL NOT duplicate persistent extension readiness panels. A remote search, sync, or export that cannot execute SHALL still show localized contextual failure and recovery guidance at the point of action. When it fails because the Tracker URL is not approved, the recovery SHALL include the request-approval action.

#### Scenario: Configure an extension-required tracker

- **WHEN** a user creates or edits a tracker that requires the extension
- **THEN** the form SHALL allow saving without rendering a duplicate extension readiness panel

#### Scenario: Remote operation fails for missing setup

- **WHEN** a user invokes a remote operation whose required extension setup is incomplete
- **THEN** that operation SHALL show its contextual error and recovery action rather than referring only to the sidebar color

#### Scenario: Remote operation fails for an unapproved Tracker URL

- **WHEN** a remote sync operation fails because the Tracker URL is not approved in the extension
- **THEN** the contextual error SHALL offer the request-approval action next to the recheck action

### Requirement: Page-side extension operations are queued to the in-flight bound

Each document SHALL cap its concurrent extension operations at the protocol's in-flight limit, queueing the rest in request order across all its call sites instead of drawing a limit error; a slot frees when the one ahead settles (success, failure or timeout). Queueing SHALL NOT change results, error classification or unknown-create handling. The page SHALL NOT raise the extension's own limit, and a limit error the extension does return SHALL still be shown.

#### Scenario: Burst larger than the limit completes without a limit error

- **WHEN** a page issues more concurrent extension operations than the in-flight limit (for example a Remote Sync day with six linked tasks on one extension tracker)
- **THEN** no operation SHALL fail with the limit error and every operation SHALL eventually execute and return its own result

#### Scenario: Failure ahead in the queue releases the slot

- **WHEN** an in-flight operation fails or times out while others are queued
- **THEN** the next queued operation SHALL be dispatched and the failed operation SHALL report only its own error

#### Scenario: Queued create keeps unknown-create semantics

- **WHEN** a time-entry creation waits in the queue and the document closes before it is dispatched
- **THEN** it SHALL fail as a definite (not unknown) failure, and a creation that was already dispatched SHALL keep the existing unknown-create handling

#### Scenario: Queue is per document

- **WHEN** two OSI documents each issue operations
- **THEN** each SHALL be bounded independently and neither SHALL wait on the other's queue

### Requirement: Issue titles are resolved inside the extension

The bridge SHALL carry remote logs with the required, nullable issue title (`remote-adapter-contract`), under the bridge protocol version. Title resolution (`remote-adapter-contract`) SHALL run inside the extension as part of the remote-log operation itself: the bridge SHALL have no separate issue-lookup operation, and lookups SHALL obey the same network confinement as the log fetch.

#### Scenario: Range fetch through the extension carries issue titles

- **WHEN** the Time Tracker App and extension share the current protocol version and the page requests a date-range fetch
- **THEN** the extension SHALL return logs with resolved or `null` issue titles

#### Scenario: No separate lookup operation

- **WHEN** a page asks the extension for an issue-lookup-by-ids operation
- **THEN** the extension SHALL reject it as an unsupported operation before any tracker request

### Requirement: Extension pages share the application's visual language

The extension popup and options page SHALL use the same component library, brand `primary` (emerald) and `neutral` (stone) palette, and typefaces as the web application. Each page header SHALL show the brand mark tinted with the `primary` color, next to the product name. Every icon and font on these pages SHALL ship inside the extension build. The pages SHALL NOT fetch icons, fonts, or styles over the network, and the extension's content security policy SHALL NOT be relaxed to allow it.

#### Scenario: Header shows the brand mark

- **WHEN** the popup or the options page opens in light or dark theme
- **THEN** its header SHALL show the open-dial brand mark in the theme's `primary` shade, next to "OSI Time Tracker"

#### Scenario: Pages render offline

- **WHEN** an extension page opens while the browser has no network access
- **THEN** every icon, font and style SHALL render, and the page SHALL make no network request to load them

#### Scenario: Popup header shows a labelled status

- **WHEN** reading the approvals or another popup operation failed
- **THEN** the header SHALL show the status "Needs attention"
- **WHEN** nothing failed and some approved origin lacks browser site access
- **THEN** the header SHALL show "Needs attention", an alert SHALL say whether a Time Tracker App or a tracker lost access and name its address (several under one title that names them all), with a restore action that opens the setup page with focus on the control that restores it, and the affected row, where the approval lists are shown, SHALL say "No access" on a line of its own
- **WHEN** nothing failed, every approval has access and tracker suggestions are pending
- **THEN** the status SHALL show the count to approve, for example "2 to approve"
- **WHEN** nothing failed or is pending and no Time Tracker App or no tracker is approved yet
- **THEN** the status SHALL read "Setup needed"
- **WHEN** a Time Tracker App and a tracker are approved, nothing failed or is pending and every approval has access
- **THEN** the status SHALL read "Ready"

#### Scenario: Status is quiet and never depends on color alone

- **WHEN** the popup header shows any status
- **THEN** it SHALL show an icon and the label as a muted caption, not a colored badge, with only Ready's icon in color, and each label SHALL always carry the same icon
- **WHEN** an approval lacks browser site access
- **THEN** the alert SHALL carry the warning color, and the header status and the row's "No access" line SHALL stay neutral

#### Scenario: Approval lists show access state per row

- **WHEN** the options page lists an approved Time Tracker App or tracker whose origin lacks browser site access
- **THEN** an alert above the lists SHALL say whether a Time Tracker App or a tracker lost access and name its address, and that row SHALL say "No access" on a line of its own; when it is the only affected approval, the alert's action SHALL restore it and the row SHALL offer no second restore action, otherwise each affected row SHALL show its own restore action next to the revoke action
- **WHEN** a row's origin has site access
- **THEN** the row SHALL show only the revoke action

#### Scenario: Icon-only actions keep an accessible name

- **WHEN** a revoke action is rendered as an icon-only button
- **THEN** it SHALL expose an accessible name that includes the affected origin, and SHALL show a tooltip with the action name on hover and focus

#### Scenario: Loading failure keeps the retry path

- **WHEN** reading approvals or permissions fails on either page
- **THEN** the page SHALL show the translated error in a titled alert, saying that nothing was deleted, together with a retry action that reads them again

### Requirement: Extension theme control

The options page SHALL offer a Theme control with exactly two values, Light and Dark. Light SHALL be the default. The extension SHALL NOT follow the operating-system color scheme. The choice SHALL be a non-secret preference stored by the extension, apply to the popup and the options page, and be applied before the page's first paint. The control SHALL be labelled, keyboard operable, and translated in `en` and `pl`.

#### Scenario: Default is light regardless of OS preference

- **WHEN** a user with no stored theme opens an extension page while the OS prefers dark
- **THEN** the page SHALL render in the light theme

#### Scenario: Choice persists and applies everywhere

- **WHEN** the user selects Dark in the options page and then opens the popup or reloads the options page
- **THEN** both pages SHALL render in the dark theme without first painting the light theme

#### Scenario: Open pages follow a change

- **WHEN** the theme changes in one options tab while another extension page is open
- **THEN** the other page SHALL switch to the new theme without a reload

#### Scenario: Storage failure falls back to light

- **WHEN** the stored theme cannot be read, or holds an unknown value
- **THEN** the page SHALL render in the light theme and stay fully usable

#### Scenario: Theme is not a system option

- **WHEN** the user opens the Theme control
- **THEN** it SHALL list Light and Dark only

### Requirement: Extension shows the app icon

The extension manifest SHALL declare the app icon for the toolbar action and the browser's extensions page in 16, 32, 48 and 128 pixel raster sizes. The icon SHALL be the brand tile, a white glyph on the brand fill (`ui-theming`), and SHALL be the same in light and dark browser themes.

#### Scenario: Toolbar shows the brand tile

- **WHEN** the built extension is loaded unpacked
- **THEN** the toolbar action and the extensions page SHALL show the brand tile icon instead of a generated letter placeholder

#### Scenario: Every declared size exists

- **WHEN** the extension build finishes
- **THEN** the build output SHALL contain a PNG for each size declared in the manifest, at its declared pixel dimensions

### Requirement: Approved Time Tracker Apps can suggest a Tracker URL

The bridge SHALL accept a credential-free suggestion message from an approved Time Tracker App. The message carries a provider and a tracker base URL. The extension SHALL take the Time Tracker App from the verified sender, never from the message, and SHALL canonicalize the Tracker URL like a manually entered one. A suggestion SHALL NOT approve anything or contact the tracker. Its result SHALL tell the Time Tracker App whether the Tracker URL was queued, was already approved, or was rejected.

#### Scenario: Suggestion queued

- **WHEN** an approved Time Tracker App suggests an unapproved Redmine base URL
- **THEN** the extension SHALL queue it for review (`remote-extension-setup`) and answer that it was queued, without any tracker request

#### Scenario: Already approved

- **WHEN** the suggested Tracker URL is already approved for the sending Time Tracker App
- **THEN** the extension SHALL answer that it is already approved and SHALL NOT queue it

#### Scenario: Time Tracker App not approved

- **WHEN** a document whose origin is not approved sends a suggestion
- **THEN** the extension SHALL reject it with the permission error and SHALL NOT queue it

#### Scenario: Invalid Tracker URL

- **WHEN** the suggested base URL carries credentials, a query, a fragment, a backslash, a traversal path or an unsupported scheme
- **THEN** the extension SHALL reject it as malformed and SHALL NOT queue it

#### Scenario: Forged Time Tracker App field

- **WHEN** the message includes a Time Tracker App origin different from the sender's
- **THEN** the extension SHALL reject the message as malformed

### Requirement: Bridge protocol version

The Time Tracker App and the extension SHALL both require the same bridge protocol version, currently 3, which carries nullable issue titles and Tracker URL suggestions. A mismatch in either direction SHALL fail the handshake and show the incompatibility/update state, so the Time Tracker App sends no operation, suggestion or secret instead of failing mid-operation.

#### Scenario: Matching versions

- **WHEN** the Time Tracker App and the extension both implement version 3
- **THEN** the handshake SHALL succeed and both operations and suggestions SHALL be available

#### Scenario: Outdated extension

- **WHEN** the installed extension implements version 2
- **THEN** the Time Tracker App SHALL show the incompatibility/update state and SHALL NOT send operations, suggestions or the tracker secret

### Requirement: Popup content scrolls within the browser's popup

The extension popup SHALL fit the height a browser allows for a popup (600 pixels). When its content is taller, the popup SHALL keep its header and any footer in place and scroll only the content between them, so the status and the footer's action stay reachable.

#### Scenario: Tall popup content

- **WHEN** the popup's content is taller than the browser allows for a popup
- **THEN** the header and footer SHALL stay visible and the content between them SHALL scroll

#### Scenario: Short popup content

- **WHEN** the popup's content fits
- **THEN** the popup SHALL be only as tall as its content and SHALL NOT show a scroll bar

### Requirement: Popup footer opens setup once set up

Once a Time Tracker App and a tracker are approved and the popup shows no error, its footer SHALL offer an "Open setup" action that opens the setup page. Before that, the popup SHALL show no footer: the checklist's current step, or the error alert's retry, is the way on.

#### Scenario: Setup complete

- **WHEN** the popup opens with a Time Tracker App and a tracker approved and nothing failed
- **THEN** its footer SHALL show "Open setup", which opens the setup page

#### Scenario: Checklist shows

- **WHEN** the popup shows the setup checklist
- **THEN** it SHALL show no footer

#### Scenario: Error shows

- **WHEN** reading the approvals or another popup operation failed
- **THEN** the popup SHALL show no footer while the error alert shows
