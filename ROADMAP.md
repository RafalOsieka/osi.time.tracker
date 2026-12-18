# Roadmap

What is planned for OSI Time Tracker. Items are grouped by area, not ordered by date; anything not listed here is not planned. Behavior that already exists is described in [`docs/behavior`](./docs/behavior/).

## Next

- **Client report:** company tax ID (NIP) and contact details.
- **Long-running timer reminder:** a notification when a timer has been running unusually long.
- **"Nothing logged today" reminder:** an optional daily nudge when no time was logged.
- **User documentation:** how to use the app.

## Browser extension

- Further UI and feature development.

## Reports

- Further expansion; direction to be decided.

## Accounts

- Self-registration.
- Password reset.
- Account deletion.
- Two-factor authentication (TOTP).
- Single sign-on (OAuth2 / OIDC).

## Codebase

- **Glossary names in code:** identifiers, test ids and test names still use words the [glossary](./GLOSSARY.md) replaced (`website` for Time Tracker App, `destination` for Tracker URL, `remoteEntry` for remote log, `provenance` for export record); rename them to its terms.

## Later

- More tracker adapters (Jira, GitLab, …).
- PWA: installable app and push notifications.
- **Agent access on the account:** the Agent tools a user turned on, shared across their browsers instead of set per browser.
- Email notifications.
