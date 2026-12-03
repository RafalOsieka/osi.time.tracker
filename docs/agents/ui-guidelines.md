# UI guidelines

Read in full before building or changing a screen. Paths are relative to `apps/web/app/` unless they start at the repository root (`apps/`, `docs/`). How a shared component behaves is specified in `docs/behavior/ui-*.md`; this file says which one to pick and how a screen is put together.

## Before you start

- Two apps have a UI: `apps/web` (Nuxt 4, server-rendered) and `apps/extension` (its popup and options page, plain Vue). Both use Nuxt UI 4 (`U*`), Tailwind 4 and Lucide icons. There is no shared UI package: the web app's components are in `components/`, the extension's in `apps/extension/src/ui/`.
- Web: components, composables and `utils/` are auto-imported. Extension: everything is imported, Nuxt UI components one by one (`import UButton from '@nuxt/ui/components/Button.vue'`, `apps/extension/src/ui/PopupPage.vue`), and each page mounts through `mountPage` inside `ExtensionApp`.
- Use an existing component; copy markup only from the model screens named here. A missing component, variant, colour, size or spacing value is a question for the developer or a change to the shared component, never a one-off in the screen.
- Every string goes through `t(...)`, in both locales in the same commit: web `useI18n()` with `apps/web/i18n/locales/{en,pl}.json`, extension `useExtensionI18n()` with `apps/extension/src/i18n/{en,pl}.json`. Every web page sets its tab title with `usePageTitle(() => t(...))`.
- Check the result in a browser, not from the source. With the local environment of `docs/development.md` running, `pnpm --filter @osi/time-tracker-screenshots capture <outDir>` captures every page in both themes from seeded users (one with data, one empty) and faked trackers, and a second run with `--set features` the dialogs, menus, empty and error states; add `--viewport phone` and `--locale pl` for the other slices, and `capture:extension <outDir>` for the extension. A new screen or state gets an entry in `apps/screenshots/src/screens.ts`. Restart `pnpm dev` after adding an icon or changing styles. When the environment is not running, say the screen is unchecked.

## Shape

- Layouts: `layouts/default.vue` (sidebar, the top bar with the timer, the page on the canvas) for every signed-in page; `layouts/auth.vue` through `definePageMeta({ layout: 'auth' })` for signed-out pages (`pages/login.vue`).
- A page is one column with `gap-6` between its blocks (`grid gap-6` in `pages/projects.vue`; the Dashboard and the reports use `space-y-6`) that opens with `PageHeader` (`TableHeader` on a list page); the page's controls (a period stepper, a toggle group) go in its slot (`pages/index.vue`).
- Content sits on one surface per block, on the canvas:
  - Data (a `UTable`, a `ColumnList`, a Dashboard panel): `rounded-xl bg-default ring ring-default dark:bg-muted`, on a `UTable` through `:ui.root` (`pages/projects.vue`, `components/DashboardTasks.vue`).
  - A group of form fields: `UCard` (`pages/profile.vue`).
  - A summary figure: `StatCard` in a `grid gap-4 sm:grid-cols-3` (`pages/index.vue`).
- Two columns split at `lg:` and stack below it (`pages/reports/client.vue`, the section rows of `pages/profile.vue`). A `ColumnList` reflows through its `narrow` tracks, not through breakpoints.
- Extension: the popup is a fixed `w-90 max-h-150` column of header, scrolling canvas and footer (`apps/extension/src/ui/PopupPage.vue`); the options page is one `max-w-2xl` column (`apps/extension/src/ui/OptionsPage.vue`).

## Components

| Component                                               | Use for                                                                                                                | Not for                                                  | Source                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------- |
| `PageHeader`                                            | The `h1` row every page opens with; page controls in its slot                                                          | A list page's create button: `TableHeader`               | `components/PageHeader.vue`           |
| `TableHeader`                                           | A list page's title and its create button; `quiet` while `EmptyState` shows, `pressed` while the create dialog is open | Other header actions                                     | `components/TableHeader.vue`          |
| `EmptyState`                                            | A page with nothing yet at all (no Projects, never tracked): a card with one call to action                            | Nothing in the chosen period or day: a `text-muted` line | `components/EmptyState.vue`           |
| `UTable`                                                | A flat list of records in fixed columns                                                                                | Rows that group, expand or edit in place: `ColumnList`   | `pages/projects.vue`                  |
| `ColumnList`, `ColumnRow`, `ColumnCell`, `ColumnDetail` | Rows that group, expand and edit in place, with aligned columns                                                        | A flat record list: `UTable`                             | `components/ColumnList.vue`           |
| `RowActions`                                            | Edit and Delete (and one extra action) at the end of a table row                                                       | Actions outside a table row                              | `components/RowActions.vue`           |
| `useAppConfirm()`                                       | Asking before an action that deletes or cannot be undone                                                               | A `UModal` of the screen's own for a yes or no           | `composables/use-app-confirm.ts`      |
| `useAppToast()`                                         | An action's outcome: `success(...)`, `error(t(messageKey))`                                                            | What must stay on screen; `useToast()` directly          | `composables/use-app-toast.ts`        |
| `UModal` + `UForm` + `FormDialogFooter`                 | Creating or editing a record                                                                                           | A confirmation: `useAppConfirm()`                        | `components/TrackerFormDialog.vue`    |
| `UAlert` `warning` `subtle`                             | A failed load, or a condition the page must explain, with its Retry                                                    | An action's failure: a toast                             | `pages/sync/[date].vue`               |
| `StatCard`                                              | One summary figure with its label and an optional caption                                                              | Any other card                                           | `components/StatCard.vue`             |
| `PeriodStepper` + `PeriodLabel`                         | Stepping through days, months or periods in a page header                                                              |                                                          | `pages/reports/monthly.vue`           |
| `UInputDate` (`range` for two ends)                     | Dates                                                                                                                  | `<input type="date">`                                    | `components/TimerAddEntryDialog.vue`  |
| `TimeField`                                             | Clock times                                                                                                            | `UInputTime` directly                                    | `components/TimeField.vue`            |
| `DurationInput`                                         | Durations typed as text                                                                                                |                                                          | `components/DurationInput.vue`        |
| `InlineEditText`                                        | Click-to-edit text in a row                                                                                            | A `UButton` styled as text                               | `components/InlineEditText.vue`       |
| `UButton` + `UPopover :modal="false"`                   | A picker inside a row (Project, activity)                                                                              | `USelect` in a row: its overlay swallows the first click | `components/TimerTaskGroup.vue`       |
| `USelect`, `USelectMenu` `searchable`                   | A choice in a form; `USelectMenu` for long lists                                                                       | A picker inside a row                                    | `pages/profile.vue`                   |
| `UTooltip`                                              | The name of an icon-only control; why a control is disabled                                                            | The `title` attribute; repeating a visible label         | `components/RowActions.vue`           |
| `OverflowTooltip`                                       | Text that may be cut short                                                                                             | Text that always fits                                    | `components/OverflowTooltip.vue`      |
| `TrackerTypeMark`                                       | Before a Tracker's or Project's name ("OP", "RM", a laptop for a local Project)                                        | The extension: `TrackerMark`                             | `components/TrackerTypeMark.vue`      |
| `TimeZoneNote`                                          | The zone a form's clock times are in                                                                                   |                                                          | `components/TimeZoneNote.vue`         |
| `AlertBody` (extension)                                 | An alert message whose line breaks start short paragraphs                                                              |                                                          | `apps/extension/src/ui/AlertBody.vue` |

Components not listed belong to one screen (`Dashboard*`, `Timer*`, `Sync*`, `TaskTitleInput`, `RemoteIssuePicker`, the dialogs, `App*`); reuse one only for what it already shows.

## How to choose

- Buttons:
  - The main action: `primary` solid, one per view (the create button in `TableHeader`, a dialog's submit, `EmptyState`'s call to action). While `EmptyState` shows, the header button is `quiet`, so the page keeps one primary.
  - Cancel, Retry and secondary actions: `neutral` `outline` (`FormDialogFooter`, `ConfirmModal`).
  - Quiet and icon-only actions in a header, toolbar or row: `neutral` `ghost` (the day's Remote Sync link in `pages/timer.vue`).
  - A table row's actions: the soft tiles of `RowActions`; a destructive confirm: `error` solid, `useAppConfirm()`'s default.
- A trigger shows it is pressed while its dialog or popover is open (`TableHeader :pressed`, `RowActions :pressed`, `aria-expanded`; `docs/behavior/ui-accessibility.md`).
- Delete: `RowActions` → `useAppConfirm({ title, description, emphasis: <name>, icon: 'i-lucide-trash-2', confirmLabel, cancelLabel })` → `$csrfFetch` `DELETE` → refresh → `toast.success`; a failure is `toast.error(t(extractCaughtMessageKey(err, 'errors.unexpected')))` (`pages/projects.vue`).
- Data: a page loads with `useAsyncData` and `useRequestFetch()`, so server rendering sends the session; changes go through `useNuxtApp().$csrfFetch`.
- Where an error shows: a field's own problem under the field (`UFormField :error`, also for a server error tied to that field); an action's failure in a toast; a failed load in a `UAlert`.
- Nothing to show: `EmptyState` when the user has never made one; one `text-muted` line in place of the content when only the chosen period or day is empty.

## Styles

- Text: `text-highlighted` titles, values and a table's first column; `text-default` body; `text-toned` a confirmation's description; `text-muted` secondary lines, help and captions; `text-dimmed` zeros and placeholders.
- Surfaces: the canvas `bg-(--app-canvas)` comes from the layout; `bg-default dark:bg-muted` data surfaces and cards; `bg-elevated` and `bg-accented` belong to floating surfaces, which `app.config.ts` already styles. `border-default` / `ring-default` for dividers and surface edges, `border-accented` for control outlines (3:1).
- Meaning: `primary` (cyan) the main action, links, selection and focus; `success` what is done or working (a Sent row, a linked Remote log, the extension connected); `error` destructive actions and refusals; `warning` (amber) what needs attention and failed loads; `neutral` everything else. Charts take `chart-1`…`chart-6`, `chart-other`, `chart-no-project`; heatmaps `heat-0`…`heat-4` (`assets/css/main.css`).
- Colours come only from these tokens: no palette shade (`bg-cyan-100`, `text-red-600`, `bg-(--ui-color-primary-900)`), `white`, `black`, hex or `oklch(...)` in a class. The ones in `components/AppTimer.vue`, `TableHeader`, `SyncDayHeader` and `pages/reports/monthly.vue` predate this rule; don't copy them.
- Sizes come from the Tailwind scale; durations and figures are `font-mono tabular-nums`. Don't add an arbitrary `text-[…]`: the existing ones (`text-[0.8125rem]` eight times, `text-[0.9375rem]`, `text-[0.6875rem]`, `text-[11px]`, and the page title's `text-[1.375rem]` in `PageHeader`) wait for a decision.
- Don't repeat what `app.config.ts` and `main.css` set: control corners (`--ui-radius`), the table's header and row style, the dialog footer, the alert look, the soft and solid button tints, and the lighter font weights of dark mode.
- Icons: Lucide (`i-lucide-*`), through a component's `icon` prop or `UIcon` at `size-4` or `size-5`.
- Extension: the same tokens, mirrored by hand in `apps/extension/src/assets/css/main.css` and `apps/extension/nuxt-ui.options.ts`. A token change lands in both apps in the same commit.

## Patterns and states

- List page: `pages/projects.vue`. `TableHeader`, then `EmptyState` or the `UTable` with `RowActions`, the form dialog and `useAppConfirm()`; `isEmpty` waits for the load, so the empty state never flashes. Departs: a failed load shows the empty state instead of an error. `pages/trackers.vue` is the same with an extra Import tile.
- Form dialog: `components/TrackerFormDialog.vue`. `UModal` with `title`, `v-model:open` and `@saved`; focus on the first field (`:content="{ onOpenAutoFocus }"`); `UForm :validate` calling `validateSchemaWithI18n(state, <shared zod schema>, t)`; controls `class="w-full"`; an optional field says so in its `hint`; `FormDialogFooter` inside the form; a toast after saving.
- Settings page: `pages/profile.vue`. Section rows: the heading and one line of description on the left, a `UCard` of fields on the right; each field saves on blur or change and only a failure toasts.
- Grouped list: `pages/timer.vue`. A `ColumnList` of days and Task groups, rows edited in place. Departs: like the list pages, a failed load shows the first-use empty state.
- Period overview: `pages/index.vue`. `PageHeader` with a `UFieldGroup` toggle and a `PeriodStepper`, a `StatCard` grid, then panels.
- Loading: a `USkeleton` in the content's shape inside a container with `aria-busy="true"` and an `aria-label` (`timer-view-loading` in `pages/timer.vue`); a `UTable` takes `:loading` and an empty `#empty` slot; an action in progress is `:loading` on its button.
- Empty: see How to choose; `EmptyState`'s call to action names the action exactly as the header button does.
- No results: no screen filters or searches a list yet; ask before adding one. Inside a picker, one muted line (`remoteIssuePicker.emptyResults` in `components/RemoteIssuePicker.vue`).
- Error: a failed load is a `UAlert` `color="warning"` `variant="subtle"` with a Lucide icon, `role="alert"`, `t(messageKey)` and a `neutral` `outline` Retry with `i-lucide-refresh-cw` in `#actions` (`pages/sync/[date].vue`; `apps/extension/src/ui/OptionsPage.vue` the same with `i-lucide-rotate-cw`). Departs: `pages/index.vue`, `pages/reports/monthly.vue` and `pages/reports/client.vue` still show a `<p class="text-error" role="alert">`.

Not to copy:

- `pages/sync/[date].vue` beyond its `UAlert`: 1,200 lines shaped by Remote Sync's rules.
- `components/TrackerImportDialog.vue`, `components/RemoteIssuePicker.vue`, `components/TaskTitleInput.vue`, `components/ProjectFormDialog.vue`'s catalog fallback: one-of-a-kind flows.
- `components/AppTimer.vue` and the pressed recipe of `TableHeader` / `SyncDayHeader`: palette colours outside the tokens.
- `pages/reports/monthly.vue`: a raw colour for zeros and a grouped header lifted into place with `-top-[1.125rem]`.

## Content and translations

- Keys are `<area>.<camelCase>`, the area being the page or feature (`projects.deleteConfirmHeader`, `timerView.addEntry.buttonLabel`). The server's `messageKey`s live under `error.*`, and a few under `errors.*` (`errors.unexpected`, `errors.auth.*`); the client translates them; each area words its own buttons (`trackers.cancelButton`).
- Use the `GLOSSARY.md` terms, and in Polish their `_Polish_` words, inflected. English copy writes them in lowercase mid-sentence ("No projects yet").
- Counts: `t(key, params, count)`; Polish messages have three forms, `one | few | many` (`apps/web/i18n/plural-rules.ts`).
- Labels name the action ("New project"); an empty state gives a title, one line saying what the thing is, and the action; a `\n` in a message starts a new line (`EmptyState`, `AlertBody`).
- An icon-only control gets an `aria-label` through `t` and a matching `UTooltip`. Elements a test touches get a `data-testid`.

## What to avoid

- Raw text in a template: ESLint `@intlify/vue-i18n/no-raw-text` fails it.
- A native `<input>`, `<select>` or `<form @submit.prevent>` where a Nuxt UI component exists; the `title` attribute for a hint; a `UModal` of the screen's own for a confirmation.
- The generic AI look:
  - Gradients (`bg-linear-*`, `bg-gradient-*`): none in the app.
  - Glass and glow (`backdrop-blur-*`, a coloured `shadow-*` or `drop-shadow`): only the running Time entry's dot (`components/AppTimer.vue`).
  - Emoji: none; icons are Lucide.
  - A card per row in a `v-for`: records share one `UTable` or `ColumnList`. The `StatCard` grids (Dashboard, Monthly, Remote Sync) are the one row of cards.
  - A surface inside a surface: a `UCard` or `rounded-xl … ring` block inside another.
  - Centred content (`text-center`, `mx-auto … items-center`): only `EmptyState`, the auth layout's heading, and a label centred in a fixed slot (the running entry's "now" in `components/TimerEntryRow.vue`).

## Keeping this file current

Update it in the same pull request when a shared component, pattern, model screen or token changes, or when the developer corrects how a screen is built. A line belongs here only if it changes how the next screen is built; how a component behaves goes in `docs/behavior/`, how it looks inside in its doc comment.
