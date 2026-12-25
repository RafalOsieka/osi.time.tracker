# AGENTS.md

Instructions for AI coding agents working on **OSI Time Tracker**. Humans start at [`README.md`](./README.md). The full coding rules are in [`docs/coding-standards.md`](./docs/coding-standards.md); this file wins on workflow, the standards win on style.

## Project overview

A self-hosted, multi-user time tracker for IT consultants. Each user has a fully isolated workspace. Time is tracked locally and exported on demand to remote issue trackers (OpenProject, Redmine). Server-side rendered with Nuxt.

- **App:** Nuxt 4, Vue 3 (`<script setup lang="ts">`), Nuxt UI 4 (Tailwind 4, Lucide icons), `@nuxtjs/i18n` (`en`, `pl`).
- **Server:** Nitro routes in `apps/web/server/api`, zod 4 boundary types, PostgreSQL 18 via Drizzle (`postgres` driver).
- **Security:** `nuxt-auth-utils` sealed cookie sessions, `nuxt-security` (CSRF, CSP, rate limiting).
- **Tooling:** pnpm workspace, Vite+ (`vp`: Vite, Vitest 5, Oxlint, Oxfmt) plus ESLint for Vue templates, a11y and i18n; Playwright for e2e.

### Domain

[`GLOSSARY.md`](./GLOSSARY.md) defines the domain language (Tracker, Project, Task, Time entry, Remote log, Export, Remote Sync and the rest) with its Polish UI words. Name concepts with its terms in code, docs, tests and UI copy.

### Hard constraints

- **Tracker API keys never reach the server.** All tracker calls run in the browser, directly or through the extension (`packages/extension-protocol`). Do not add server-side proxying or credential storage (why: [ADR-0001](./docs/adr/0001-tracker-calls-never-pass-through-the-server.md)).
- **Remote calls are on demand only.** No background sync, polling or scheduled jobs against trackers (ADR-0001).
- **Users are isolated.** Every query is scoped to the authenticated user.
- **Deployment details stay private.** This repository and its workflow logs are public. Never write the production address, access credentials or specifics of the hosting infrastructure into files, issues, PRs, commits or logs; use placeholders and masked secrets (`deploy/osieka-dev/README.md`).
- **Behavior is described in `docs/behavior`**, one file per capability. Read the files a change touches and update them with the code, following [`docs/behavior/guideline.md`](./docs/behavior/guideline.md).

## Commands

Use `pnpm` (or `pnpx` for one-off CLIs), never `npm`, `npx` or `yarn`. Run `pnpm install` again after pulling. Setting up the local environment (Docker, `.env`, database, local trackers) is a human task described in [`docs/development.md`](./docs/development.md); assume it is done.

```bash
pnpm dev             # dev server on http://localhost:3000
pnpm build           # production build (apps/web/.output)
pnpm build:packages  # build workspace libraries in dependency order (cached)
pnpm type-check      # builds the libraries, then type-checks every package
pnpm lint            # builds the libraries, then Oxlint and ESLint
pnpm lint:fix        # auto-fix Oxlint and ESLint issues
pnpm format          # Oxfmt
pnpm format:check
pnpm db:generate     # new migration after a schema change (written to apps/migrator/migrations)
pnpm db:migrate      # apply pending migrations
```

### Vite+ (`vp`)

- `vp <name>` runs a built-in (`vp lint`, `vp fmt`, `vp test`); `vp run <name>` runs a `package.json` script. They differ here: `vp dev` is not `pnpm dev`, and root `vp test` finds no tests, since each package keeps its own. Prefer the `pnpm` scripts above.
- Root scripts drive packages with `vp run --filter …` in dependency order.
- `vp check` covers formatting and Oxlint only. It does **not** replace `pnpm lint`, `pnpm format:check` and `pnpm type-check`.
- `vp why <package>` explains the dependency graph; `vp env doctor` diagnoses runtime and package-manager problems. Docs: `node_modules/vite-plus/docs` or https://viteplus.dev/guide/.

## Testing

```bash
pnpm test:unit       # unit tests of every package
pnpm test:nuxt       # component/integration tests (apps/web/test/nuxt, nuxt env)
pnpm test:e2e:db     # Postgres only: schema, migrator, server utils
pnpm test:e2e:api    # HTTP against a booted Nuxt server
pnpm test:e2e:ui     # Playwright journeys (needs Chromium)
pnpm test:e2e        # db + api + ui
pnpm test:e2e:dev    # api/ui against the Nuxt dev server (faster loop)
pnpm test:extension  # extension unit + unpacked browser tests (needs Chromium)
pnpm test:coverage   # Vitest v8 coverage for web unit + nuxt
pnpm test:coverage:e2e-db  # Vitest v8 coverage for the db e2e project (needs Docker)
pnpm package:check   # tracker/protocol packages without Nuxt
```

- Focus one test: from the package directory, `pnpm exec vp test run -t "<test name>"`.
- Test files are `*.spec.ts` under the matching `test/` project directory; e2e helper files are kebab-case.
- Which suite owns a failure: `apps/web/test/nuxt` = component with mocks; `apps/web/test/e2e/api` = HTTP contract; `apps/web/test/e2e/ui` = journey and production wiring.
- api/ui e2e use a production build against `postgres:18-alpine`. `NUXT_TEST_SKIP_BUILD=1` reuses `apps/web/.output`. Mutating specs seed a unique user per test. Missing Docker/Chromium skips locally and fails in CI.
- Remote trackers are always mocked (fake HTTP, `page.route`); there is no live tracker suite.
- Fix bugs test-first: a failing regression test before the fix, kept afterwards.
- Assert on `data-testid`, keep tests deterministic, and never weaken, skip or delete a test to get green.
- UI e2e waits for hydration after every full page load: `page.goto(…, { waitUntil: 'hydration' })` and `reloadHydrated(page)`, enforced by ESLint.
- E2E layout, coverage and known build pitfalls: [`docs/e2e-guideline.md`](./docs/e2e-guideline.md).

## Code style

Formatting is owned by Oxfmt (2 spaces, single quotes, semicolons, trailing commas, ~100 columns). The rules agents break most often:

1. No explicit `any`. A justified exception uses `// oxlint-disable-next-line typescript/no-explicit-any -- reason`. `as unknown as` is forbidden in `app/`.
2. `catch (err)` without `: unknown`; narrow with `instanceof` on real classes (`FetchError`, `RemoteAdapterError`, `Error`) or a schema parse, not `isX` wrapper helpers.
3. Cross-boundary shapes are defined once in `apps/web/shared/types` as zod schemas (`camelCaseSchema`) with response types named `PascalCaseDto`; derive inputs with `z.infer`.
4. One `defineEventHandler` per route file (`name.<method>.ts`), typed with its DTO. Import server helpers from `nuxt/server`, not `h3` or auto-imports; only Nitro plugins stay on Nitro/h3. Resolve the authenticated user first, validate with `readZodBody` / `getZodQuery`, and map `ZodError` to a `422` with `{ messageKey, params }` (never `received`).
5. The server never returns rendered text; clients translate `messageKey`. Timestamps cross the wire as ISO strings.
6. Database access only through `getDb()`, bound once per handler (`const db = getDb()`).
7. No hard-coded user-facing text: use `t(...)` and keep `en` and `pl` catalogs in parity.
8. Use Nuxt UI components over native elements. Dates use `UInputDate` (or its `range` variant), clock times the shared `TimeField`, free-text durations `DurationInput`; never `<input type="date">`.
9. Timezone math uses `Temporal`, and every display format passes the user's timezone (`useProfile().effective.timeZone`).
10. Destructure `defineProps()` when props are used in script; never assign it to a `props` object.
11. Accessibility targets WCAG 2.1 AA: labels, `aria-*`, keyboard operability, `UTooltip` instead of `title`.

## Project structure

```
apps/web/                     Nuxt app: app/, server/, shared/, i18n/, test/
apps/web/server/db/schema/    Drizzle schema (migrations live in apps/migrator)
apps/migrator/                Committed SQL migrations + one-shot runner (also the prod image)
apps/extension/               Chrome/Edge MV3 extension, built with Vite
apps/dev-seed/                Seeds local OpenProject/Redmine (`pnpm trackers:seed`)
apps/screenshots/             Screenshot set for design reviews (see docs/development.md)
packages/remote-trackers/     Provider adapters behind a neutral contract
packages/extension-protocol/  Message protocol shared by web app and extension
packages/ui-theme/            Design tokens, Nuxt UI theme and marks shared by web app and extension (source, no build)
deploy/osieka-dev/            Compose template and runbook of the one private instance
docs/                         Connecting trackers, development, coding standards, e2e guideline
docs/behavior/                Observable behavior, one file per capability
```

## Lint preset

Oxlint extends `@cloudflare/oxlint-config` in the `lint` block of `vite.config.ts`. Every enabled rule is an error, so each finding fails `pnpm lint` and CI.

- Fix the code a rule flags. Do not add a disable comment, and turn a rule off or on in `vite.config.ts` only on request; a rule that is off there has a comment saying why.
- Some rules read types. They see the workspace libraries through their built `dist`, which is why `pnpm lint` builds them first, and they cannot read `.vue` files: a type that a `.ts` file needs lives in a `.ts` file, not in a component.

## Pull requests and commits

- Branch names: `<conventional type>/<issue>-<kebab-case-summary>` (`feat/165-preset-contractor-details`), or `<conventional type>/<kebab-case-summary>` without an issue; `research/<topic>` and `prototype/<topic>` for exploration.
- PR titles follow Conventional Commits (checked in CI), with a scope when one fits: `feat(web): …`, `fix(remote-trackers): …`, `chore: …`.
- Descriptions: in English, no template. Open with the problem, then how it is solved. Tickets are not required.
- One logical change per commit. Tests and i18n catalogs change in the same commit as the code they cover.
- Before opening a PR: `pnpm lint`, `pnpm format:check`, `pnpm type-check`, `pnpm test:unit`, `pnpm test:nuxt`, and `pnpm test:e2e` when server behavior changes. After moving files or changing imports, re-run `pnpm lint`.
- Keep PRs focused and small.
- Review replies: in English.

## Security

- Never log or commit secrets (`.env`, session password, tracker API keys).
- Mutating endpoints rely on CSRF protection and the session; do not bypass `nuxt-security` settings.
- Optional `CONSOLA_LEVEL=4` logs every SQL statement when debugging the server.

## Agent skills

### Issue tracker

Issues live in this repository's GitHub Issues, through the `gh` CLI. The repository is public, so the deployment-privacy constraint applies to every issue and comment. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Dependency updates

Dependencies move in a deliberate agent session, not through bot PRs: Vite+ moves with `vp migrate`, holds live in `update.ignoreDeps`, and toolchain steps are the user's. See `docs/agents/dependency-updates.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repository root, created lazily. See `docs/agents/domain.md`.

### UI

- Read `docs/agents/ui-guidelines.md` before building or changing UI, in `apps/web` or `apps/extension`.
- A change to a shared component or a new pattern updates the guidelines in the same pull request.
- A correction from the developer about UI becomes a rule in the guidelines.

### Design reviews

- Screenshots: `pnpm --filter @osi/time-tracker-screenshots capture <folder> [--viewport desktop|tablet|phone] [--set pages|features] [--locale en|pl]`, against a freshly started `pnpm dev` in `docs/development.md`'s environment, writes `<theme>-<screen>.png` for each theme the screen has in `<folder>/screens.json`, which also titles and describes each screen. Desktop is 1280 × 800 and tablet 834 × 1112, both at 1x; phone is 390 × 844 at 2x. Pages are captured whole; dialogs, popovers and menus at viewport height. `pages` is every page as it opens, in light and dark; `features` is what the pages open or turn into (dialogs, popovers, menus, empty and error states), in light, with one screen of each kind in dark too. The extension: `capture:extension <folder> [--locale en|pl]`, which needs neither the app nor the database.
- Each round restarts `pnpm dev` before capturing (a server started before a change serves stale icons and styles). The database needs no reset: each capture inserts fresh users.
- One capture is one slice, in its own folder. In order: desktop `pages`, desktop `features`, tablet and phone the same way, then `--locale pl` `pages` per size (Polish copy is longer and truncates first), and last the extension.
- Judge against: the rules a screenshot can show in `docs/agents/ui-guidelines.md`, and `GLOSSARY.md`, with its Polish words in a `pl` slice. No screen is mapped to a spec issue.

### Roadmap

`ROADMAP.md` lists what is planned but not yet picked up. When a spec or a wayfinder map postpones a topic, add it there; remove it once the topic is picked up or ships.
