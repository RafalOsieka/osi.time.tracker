# ui-routing

## Purpose

Which pages exist and who may see them: a public login page, private-by-default routes guarded during server rendering, safe redirects after login, and navigation that never waits for page data.

## Requirements

### Requirement: File-based routing shell

The application SHALL use file-based routing, rendering each page inside its layout. Every completed route change SHALL be announced to assistive technologies, and a progress bar in the theme's primary color SHALL show at the top of the viewport while a client-side route change is in progress.

#### Scenario: Router renders the matched page

- **WHEN** a user navigates to a route that maps to a page under `app/pages/`
- **THEN** the application SHALL render that page inside its resolved layout

#### Scenario: Route changes are announced

- **WHEN** a route change completes
- **THEN** the new route SHALL be announced for assistive technologies

#### Scenario: Route change shows progress

- **WHEN** a client-side route change starts and has not yet finished
- **THEN** a progress bar SHALL be visible at the top of the viewport and SHALL disappear when the change finishes

### Requirement: Public login page on the auth layout

The application SHALL expose a public `/login` page that renders the login form on the `auth` layout, with the `login-form`, `email`, `password`, `login-button` and `login-error` test hooks. The auth layout heading SHALL show the application brand mark with the full application title (`layout.title`); the mark is decorative and the title remains the heading text.

#### Scenario: Unauthenticated visitor can view login

- **WHEN** an unauthenticated visitor navigates to `/login`
- **THEN** the login form SHALL render within the `auth` layout without any nav or logout control

#### Scenario: Successful login redirects to target

- **WHEN** the user submits valid credentials and a sanitized same-origin `?redirect` query is present
- **THEN** the application SHALL navigate to that target, otherwise SHALL navigate to `/`

#### Scenario: Failed login shows an error

- **WHEN** login fails
- **THEN** an error message SHALL be shown via the `login-error` hook and the user SHALL remain on `/login`

#### Scenario: Login heading shows mark and title

- **WHEN** the login page is rendered
- **THEN** the auth layout heading SHALL show the application brand mark with the full application title, and assistive technology SHALL read only the title

### Requirement: Timer view page on the default layout

The application SHALL expose a `/timer` page that renders the timer view within the `default` layout. The page SHALL present a page-level header with a title and a primary action for adding a manual time entry. Initial timer-view data SHALL be available from SSR (`tracking-timer-view`, `tracking-api`). Logout is reachable from the shell's account menu (`ui-shell`).

#### Scenario: Authenticated user sees the timer view

- **WHEN** an authenticated user navigates to `/timer`
- **THEN** the application SHALL render the timer view inside the `default` layout

#### Scenario: Page header offers add entry

- **WHEN** an authenticated user views `/timer`
- **THEN** the page header SHALL expose a primary control to open the manual add-entry dialog

### Requirement: Dashboard page on the default layout

The application SHALL expose the Dashboard (`tracking-dashboard`) at `/` within the `default` layout. It SHALL be where a user lands after login, or after opening `/login` while authenticated, when no other address was requested.

#### Scenario: Authenticated user sees the Dashboard

- **WHEN** an authenticated user navigates to `/`
- **THEN** the application SHALL render the Dashboard inside the `default` layout

#### Scenario: Login without a requested address

- **WHEN** a user logs in on `/login` without a `?redirect` query
- **THEN** the application SHALL show the Dashboard with the address `/`

#### Scenario: Unauthenticated visitor to the root address

- **WHEN** an unauthenticated visitor requests `/`
- **THEN** the guard SHALL redirect to `/login?redirect=/`, and a successful login SHALL end on the Dashboard

### Requirement: Private-by-default navigation guard

A single global middleware SHALL protect every page. A page is private unless it declares `public: true`. The guard SHALL run during SSR using the session cookie and SHALL NOT use browser-only APIs.

#### Scenario: Unauthenticated access to a private route redirects to login

- **WHEN** an unauthenticated visitor navigates to a private route
- **THEN** the guard SHALL redirect to `/login?redirect=<to.fullPath>`

#### Scenario: Authenticated access to login redirects away

- **WHEN** an authenticated user navigates to `/login`
- **THEN** the guard SHALL redirect to the sanitized `?redirect` target, or `/` when none is present

#### Scenario: Deep link survives the login round-trip

- **WHEN** an unauthenticated visitor follows a deep link and then logs in
- **THEN** the application SHALL navigate to the originally requested path after authentication

#### Scenario: Open-redirect attempt is rejected

- **WHEN** the `?redirect` value is absolute or protocol-relative (e.g. `//evil.com`) rather than a same-origin path starting with a single `/`
- **THEN** the guard SHALL ignore it and use `/` instead

### Requirement: Unknown addresses answer 404

A request for an address that no page matches SHALL be answered with HTTP 404, for every visitor: a browser gets the not-found page, a client that asks for JSON gets the error as JSON. A visitor without a session SHALL NOT be redirected to `/login` for such an address. An address that matches a page, including a page with a parameter such as `/sync/<date>`, SHALL go through the guard.

#### Scenario: Unknown address without a session

- **WHEN** an unauthenticated visitor requests an address no page matches, such as `/no-such-page`
- **THEN** the response SHALL be HTTP 404 without a redirect to `/login`, as HTML for a browser and as JSON for a client that asks for JSON

#### Scenario: Unknown address with a session

- **WHEN** an authenticated user requests an address no page matches
- **THEN** the response SHALL be HTTP 404 with the not-found page

#### Scenario: Parameterized page still guarded

- **WHEN** an unauthenticated visitor requests `/sync/2026-01-05`
- **THEN** the guard SHALL redirect to `/login?redirect=/sync/2026-01-05`

### Requirement: No login flash and accessible routing

Route protection SHALL resolve server-side so that protected markup is never painted for unauthenticated users (no login flash). The guard MUST NOT reference `window`, `localStorage`, or other browser-only globals, and route-change announcements SHALL be preserved.

#### Scenario: No protected markup before redirect

- **WHEN** an unauthenticated visitor requests a private route
- **THEN** the redirect SHALL be resolved during SSR before any protected page markup is sent to the browser

#### Scenario: Guard runs without browser globals

- **WHEN** the guard executes on the server
- **THEN** it SHALL complete without referencing browser-only APIs

### Requirement: Client navigation does not wait for page data

On client-side navigation, an authenticated page SHALL render immediately and show a loading state (never its "empty" state) for data still pending, without delay, then fill in when the data arrives. On a full page load, page data SHALL be resolved during SSR using the request's session cookie, so the first paint contains it, including an empty state. A failed load SHALL show the page's error state, not a stuck loading state.

#### Scenario: Navigation switches before data arrives

- **WHEN** the user navigates client-side from one authenticated page to another whose data request is still pending
- **THEN** the destination page SHALL be shown with its loading state before that request completes

#### Scenario: Loading state is not confused with empty data

- **WHEN** a page's list data is still pending after client navigation
- **THEN** the page SHALL NOT render its "no items" empty state until the response confirms there are no items

#### Scenario: Server-rendered first paint still contains data

- **WHEN** an authenticated page such as `/trackers` or `/projects` is requested directly (full page load with SSR)
- **THEN** the HTML response SHALL contain the page rendered with its data, not the loading state, without depending on a client fetch after mount

#### Scenario: Hard reload empty state

- **WHEN** an authenticated user with no items performs a full document load of a list page
- **THEN** the page SHALL render its empty state from the SSR-resolved empty list without a mandatory client fetch

#### Scenario: SSR list uses the session cookie

- **WHEN** a page resolves its data during SSR
- **THEN** the request SHALL carry the session cookie of the incoming HTTP request

#### Scenario: Failed load leaves the loading state

- **WHEN** a page's data request fails after client navigation
- **THEN** the page SHALL replace the loading state with its error state

#### Scenario: Report pages do not block navigation

- **WHEN** the user navigates client-side to `/reports/monthly` or `/reports/client`
- **THEN** the route change SHALL complete without waiting for the report, preset, or tracker requests
