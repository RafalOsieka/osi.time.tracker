# UI guidelines

Read in full before building or changing a screen. Paths start at `apps/web/app/` unless they start with `apps/`, `packages/` or `docs/`. Component behavior is in `docs/behavior/ui-*.md`; this file says what to pick and how a screen is put together.

## Before you start

- Two apps have a UI, both Nuxt UI 4, Tailwind 4 and Lucide: `apps/web` (Nuxt, auto-imports components, composables and `utils/`) and `apps/extension` (plain Vue: import each Nuxt UI component, `@nuxt/ui/components/Button.vue`, and mount pages with `mountPage`). What both show is in `packages/ui-theme` (`@osi/time-tracker-ui-theme/<file>`): tokens (`theme.css`), the shared Nuxt UI theme (`nuxt-ui.ts`), `BrandMark`, `TrackerTypeMark`. A package component imports nothing from Nuxt UI (it would load a second copy).
- Use an existing component and copy markup only from the model screens named here. A missing component, variant, colour, size or spacing is a question for the developer, never a one-off in the screen.
- Every string goes through `t(...)` in both locales in the same commit (web `apps/web/i18n/locales`, extension `useExtensionI18n()` and `apps/extension/src/i18n`); every web page sets `usePageTitle`.
- Check the result in a browser. With `docs/development.md`'s environment running, `pnpm --filter @osi/time-tracker-screenshots capture <outDir>` shoots every page in light and dark (seeded users, faked trackers); add `--set features` for dialogs, menus, empty and error states, `--viewport phone`, `--locale pl`, or `capture:extension`. A new screen or state gets an entry in `apps/screenshots/src/screens.ts`. Restart `pnpm dev` after a new icon or style change. Without the environment, say the screen is unchecked.

## Shape

- Layouts: `default` for signed-in pages, `auth` (`definePageMeta({ layout: 'auth' })`) for signed-out ones (`pages/login.vue`).
- A new page gets a navigation item in `components/AppSidebar.vue` (`nav.<area>`) and scenarios in `docs/behavior/ui-shell.md` and `ui-routing.md`; its route and icon are the developer's call, and its `EmptyState` reuses that icon.
- A page is a `space-y-6` column (block flow, so a wide table or heatmap scrolls inside its panel instead of widening the page) opening with `PageHeader`, or `ListHeader` on a list page; page controls (period stepper, `SegmentedControl`) go in its slot (`pages/index.vue`), and a line about the whole page in its `#subtitle` (`pages/profile.vue`).
- Each block is one surface on the canvas, all one look: `panel` (`packages/ui-theme/src/theme.css`) for data, on a `UTable` as `:ui="{ root: 'panel' }"` (`pages/projects.vue`) and built into `ColumnList` and `StatCard`; `UCard` for a group of form fields (`pages/profile.vue`); `StatCard`s in a `grid gap-4 sm:grid-cols-3` for summary figures (`pages/index.vue`).
- A section's title sits on the canvas above its card, `text-base font-semibold`, with one muted line under it; two sections side by side both have the line, so their cards start level (`pages/index.vue`).
- A two-part page splits into two columns from `md:` (`pages/reports/client.vue`, `pages/profile.vue`), and a desktop width cap gives way below `lg:`, so the content meets the page's right edge. A `ColumnList` reflows through its `narrow` tracks, or below 52rem through its two-line `medium` layout (`pages/sync/[date].vue`): each caption on the lane of the line it labels, line 1's text centred on its tallest item.
- Below `lg:` a table's figure and action columns size to their content and its text column takes the rest; a short label wraps to a muted second line instead of truncating, and a column that would hold only an icon or a short state folds in as its neighbour's second line (`pages/trackers.vue`). No list scrolls sideways at tablet width.
- Extension: the popup is a `w-90 max-h-150` column of header, scrolling canvas and footer (`PopupPage.vue`); the options page one `max-w-2xl` column (`OptionsPage.vue`), both in `apps/extension/src/ui/`.

## Components

| Component | Use for | Not for | Source |
| --- | --- | --- | --- |
| `PageHeader` | The `h1` row a page opens with; controls in its slot | A list page: `ListHeader` | `components/PageHeader.vue` |
| `ListHeader` | A list page's title and create button; `quiet` while `EmptyState` shows, `pressed` while its dialog is open | Other header actions | `components/ListHeader.vue` |
| `EmptyState` | Nothing made yet (no Projects, never tracked): a card with one call to action | An empty period or day: a `text-muted` line | `components/EmptyState.vue` |
| `UTable` | A flat list of records in fixed columns | Rows that group, expand or edit in place: `ColumnList` | `pages/projects.vue` |
| `ColumnList`, `ColumnRow`, `ColumnCell`, `ColumnDetail` | Rows that group, expand and edit in place, columns aligned; on the canvas, `ColumnSection` makes each group (a day) its own card and `ColumnHeaderRow` puts the column captions in the first one | A flat list: `UTable` | `pages/timer.vue` |
| `RowActions` | Edit, Delete and one extra labelled action at a table row's end | Actions outside a row | `components/RowActions.vue` |
| `SegmentedControl` | One of a few views in a header (Week, Month, Year; Project or Tracker); a picker's search mode, with `floating` on a dialog or popover (`components/RemoteIssuePicker.vue`) | A choice in a form: `URadioGroup`; a `UFieldGroup` of buttons | `components/SegmentedControl.vue` |
| `useAppConfirm()` | Asking before a delete or anything irreversible, in the compact confirmation shell | A `UModal` of the screen's own | `composables/use-app-confirm.ts` |
| `useAppToast()` | An action's outcome: `success(...)`, `error(t(messageKey))` | What must stay on screen; `useToast()` | `composables/use-app-toast.ts` |
| `UModal` + `UForm` + `FormDialogFooter` | Creating or editing a record | A confirmation | `components/TrackerFormDialog.vue` |
| `LoadError` | A failed load, in place of what it could not load, with Retry | An action's failure: a toast | `components/LoadError.vue` |
| `UAlert` `warning` `subtle` | A condition the page must explain (Trackers that did not answer, a preset's removed Trackers), on the attention surface; `rounded-xl` on the canvas | A failed load | `pages/sync/[date].vue` |
| `StatCard` | One summary figure with label and optional caption | Any other card | `components/StatCard.vue` |
| `PeriodStepper` + `PeriodLabel` | Stepping days, months or periods in a page header |  | `pages/reports/monthly.vue` |
| `UInputDate` (`range`), `TimeField`, `DurationInput` | Dates, clock times, durations typed as text | `<input type="date">`, `UInputTime` | `components/TimerAddEntryDialog.vue` |
| `InlineEditText` | Click-to-edit text in a row | A `UButton` styled as text | `components/InlineEditText.vue` |
| `UButton` + `UPopover :modal="false"` | A picker inside a row (Project, activity), a `row-field` with the field corner | `USelect` in a row: its overlay eats the first click | `components/TimerTaskGroup.vue` |
| `USelect`, `USelectMenu` `searchable` | A choice in a form; `USelectMenu` for long lists | A picker inside a row | `pages/profile.vue` |
| `UTooltip` | Naming an icon-only control (with a matching `aria-label`); why a control is disabled | The `title` attribute; repeating a visible label | `components/RowActions.vue` |
| `OverflowTooltip` | A value that may be cut short: one line with `truncate` inside, never shortened by hand | Text that always fits | `components/OverflowTooltip.vue` |
| `TrackerTypeMark`, `BrandMark` | "OP", "RM" or a laptop before a Tracker's or Project's name; the app's mark, with `label` when no name sits beside it |  | `packages/ui-theme/src/` |
| `TimeZoneNote` | The zone of a form's clock times |  | `components/TimeZoneNote.vue` |
| `AlertBody` (extension) | An alert message whose line breaks start short paragraphs |  | `apps/extension/src/ui/AlertBody.vue` |

Components not listed belong to one screen (`Dashboard*`, `Timer*`, `Sync*`, `TaskTitleInput`, `RemoteIssuePicker`, the dialogs, `App*`); reuse one only for what it already shows.

## How to choose

- Buttons are semibold pills (the theme sets it). The main action is `primary` solid, one per view (`ListHeader`'s create, a dialog's submit, `EmptyState`'s call to action, which makes the header button `quiet`). Cancel, Retry and other secondary actions are `neutral` `outline`; quiet and icon-only actions in a header, toolbar or row `neutral` `ghost` (the day's Remote Sync link in `pages/timer.vue`). A trigger looks pressed while its dialog or popover is open (`:pressed`, `aria-expanded`): a fill, never a ring (a solid button takes `PRESSED_SOLID_CLASS`, `utils/pressed-trigger.ts`; a sidebar footer trigger `bg-selected`); the focus ring is for keyboard focus.
- Row actions stay quiet so the values lead: `RowActions`' neutral ghost icons, Delete turning red and continue turning primary only on hover and focus; a row's one extra action a small `neutral` `soft` pill with its label ("Import history", `pages/trackers.vue`). One action has one label everywhere ("Link issue", as text in the Timer's dense rows and a pill in Remote Sync). A lone icon-only Delete beside a form field is an `error` `soft` `square` (`pages/reports/client.vue`).
- Stop is not destructive (the Time entry is kept): a solid `primary` round button with a white square, the same circle in the top bar and on the running row (`components/AppTimer.vue`).
- Fields: a form field keeps its 3:1 outline at rest (dialogs, `pages/profile.vue`, `pages/login.vue`). A field inside a table row is quiet: `row-field` (`assets/css/main.css`) gives a hairline at rest, the outline on hover and the ring on focus (Remote Sync's Export comment, Activity and Export duration, the Timer's entry times). Pills are for actions only; a field or a picker trigger takes the field corner.
- Touch: density follows the primary pointer, not the width (`pointer-coarse:`), so a narrow window with a mouse keeps the desktop density. Under a coarse pointer every control a finger hits has a 44 × 44 px target: buttons, fields, steppers, segmented controls, menu items and list options grow to 44 px (the theme and the shared components already do; no option opens highlighted); a quiet icon button or text link keeps its look and takes `touch-target` (`packages/ui-theme/src/theme.css`), its hit area never reaching into a neighbouring field; a checkbox or radio is one target with its label, and with a description one block, the description 4 px under the label (`components/TrackerFormDialog.vue`). Targets never overlap and stay inside their container's inner padding (a `ColumnList` column with `touchTarget`): 8 px between targets in a row and between stacked fields, 12 px between header controls. A dialog's footer pills and a lone pill in an overlay or state take `utils/dialog-actions.ts` (16 px ends, a minimum width).
- Hover is not an input on touch: an explanation shown on hover opens on tap under a coarse pointer (`composables/use-coarse-pointer.ts`, `components/ReportFlaggedValue.vue`); copy that names the input renders both variants, switched by `pointer-coarse:`; a dense grid keeps its cells, and a tap opens a popover that carries the action (`components/DashboardHeatmap.vue`). A tap popover (`utils/tap-popover.ts`) is titled with the name the legend or the state uses, the explanation muted under it, 8 px from the tapped item, inside the page gutter and off a card's edge, and leaves a grid's axis labels readable; while it is open the tapped item shows `bg-touch-pressed` (a pale emerald wash, the accented step in dark), never a ring or the disabled look.
- Overlays on touch: a form dialog sits 96 px from the top so the on-screen keyboard leaves its footer in view, and a confirmation stays centred (`app.config.ts`, `utils/confirm-dialog-ui.ts`); a picker with a search field opens above its trigger (`components/RemoteIssuePicker.vue`), and a popover whose fields are optional opens without focusing one. An overlay from the drawer stays inside it, as wide as the footer controls, its rows stacking a caption under the name rather than widening it, and in dark one step above the drawer (`utils/drawer-footer-overlay.ts`). A popover that reaches the page header covers its action whole or leaves it whole.
- Delete: `RowActions` → `useAppConfirm({ title, description, emphasis: <name>, confirmLabel, cancelLabel })` (red confirm by default) → `$csrfFetch` `DELETE` → refresh → `toast.success`, or `toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')))` (`pages/projects.vue`).
- Data loads with `useAsyncData` and `useRequestFetch()`, so server rendering sends the session; changes go through `useNuxtApp().$csrfFetch`.
- Errors: a field's own problem under the field (`UFormField :error`, a server error tied to it too), an action's failure in a toast, a failed load in `LoadError`.
- Nothing to show: `EmptyState` when the user has never made one, naming its action as the header button does; one `text-muted` line in place of the content when only the chosen period or day is empty. In a table, an empty figure is a muted "–" (a totals row keeps `0:00`), and a mark that only repeats what the row already shows is left out (a count of one, an attention icon beside an empty field that says what is missing).

## Styles

- Text: `text-highlighted` titles, values, a table's first column; `text-default` body; `text-toned` a confirmation's description; `text-muted` secondary lines, help, captions; `text-dimmed` zeros, placeholders.
- Surfaces: the layout sets the canvas, a soft warm stone (dark mode: a near-black warm grey, never blue charcoal), and the sidebar and top bar sit on it behind hairlines. Blocks are `panel` or `UCard`: a white card with a hairline edge and a faint shadow, 18 px corners (dark mode: a raised warm grey). `bg-selected` marks the selected navigation item and the account control on Profile (a pale wash in light mode, the card surface in dark mode, emerald only on icon and label); `bg-wash` an icon chip, `bg-wash/60` a list mark; `bg-attention` with `ring-attention-edge` a note that needs attention (`components/DashboardExportBacklog.vue`, every warning `UAlert`); `bg-elevated` and `bg-accented` are for floating surfaces, already styled by the theme. Dialogs (24 px corners), popovers and menus share one shadow; in dark mode they sit on the elevated layer with a hairline a step above it, their dividers visible, and a neutral nested in them keeps its step (a segmented track sinks, a neutral chip rises). `border-default` / `ring-default` for dividers and edges, `border-accented` for control outlines (3:1).
- Meaning: colour is spent on few things. `primary` (deep emerald) the main action, links, selection, focus and the Running time entry; `success` is the same emerald, told apart by its icon and word (a Sent row's check, a linked Remote log), never by a second green; `error` (a deep, quiet red) a destructive confirm and a refusal, not row icons at rest; `warning` (golden amber) what needs attention, once per problem (a failure a page's alert names is not marked again on its rows, and the alert holds the one Retry); `neutral` (warm stone) the rest, passive marks included (`TrackerTypeMark`, `StatCard`'s icon). Dark mode takes red and green a notch quieter. Charts `chart-1`…`chart-6`, `chart-other`, `chart-no-project`, a muted family without red or amber; heatmaps `heat-0`…`heat-4`, a stone zero rising through sage to emerald.
- Colours only from tokens: no palette shade (`bg-emerald-100`, `bg-(--ui-color-primary-900)`), `white`, `black`, hex or `oklch(...)`. ESLint fails them and any disable comment for the rule (`tools/eslint/theme-colours.mjs`); a missing colour is a new token, asked for first.
- Sizes: the Tailwind scale plus `text-caption` (13 px: captions, figure labels, secondary row text) and `text-title` (a page's `h1`). No arbitrary `text-[…]`; a new size is a `--text-*` token in `theme.css` and in `tv` in `nuxt-ui.ts`, or Nuxt UI components drop it. Icons are Lucide, through an `icon` prop or `UIcon` at `size-4` or `size-5`. Dark mode keeps light mode's weights.
- Figures: durations and numbers are `tabular-nums` in the text face, totals semibold. A duration is `h:mm` (`formatReportDuration`); only the Running time entry adds seconds (`0:47:06`, `formatDuration`). A single day drops the year when it is the current one ("Thursday, December 3"), a month keeps it ("December 2026"), and clock times use the 24-hour clock the app formats them in.
- Don't repeat what the theme sets: pill buttons, field (12 px) and card (18 px) corners, the table's header and rows, the dialog footer, the alert look, button tints. A token or Nuxt UI setting both apps use goes in `packages/ui-theme`; one app's own in its `main.css` and `app.config.ts` (`apps/extension/nuxt-ui.options.ts`).

## Patterns and states

- List page: `pages/projects.vue` (`pages/trackers.vue` adds an "Import history" pill). `ListHeader`, then `LoadError`, `EmptyState` or the `UTable` with `RowActions`; the form dialog; `useAppConfirm()`. `isEmpty` waits for the load and stays false after a failed one.
- Form dialog: `components/TrackerFormDialog.vue`. `UModal` with `title`, `v-model:open`, `@saved`; focus on the first field (`:content="{ onOpenAutoFocus }"`); `UForm :validate` with `validateSchemaWithI18n(state, <shared zod schema>, t)`; `class="w-full"` controls; "optional" in a field's `hint`; `FormDialogFooter` inside the form; a toast after saving.
- Confirmation: `components/ConfirmModal.vue` (Remote Sync's Export review too), in `CONFIRM_DIALOG_UI` (`utils/confirm-dialog-ui.ts`): about 480 px, no close X, no dividers, no icon chip; the title, a toned description, any content, then Cancel and the confirm, the only control in colour.
- Multi-step dialog: the step is a muted caption under the title ("Step 1 of 4 · Period", `components/TrackerImportDialog.vue`), not an icon stepper.
- Popover: 16 px insets, a semibold title, content, actions on their own right-aligned row (`components/AppTimer.vue`'s start editor). One opened from the top bar opens below the bar, end-aligned with its edge. Menus and pickers highlight an option with a fill, never an outline, in regular weight; a chosen value takes a trailing primary check.
- Settings page: `pages/profile.vue`. Rows of a heading and one description line beside a `UCard` of fields; each field saves on blur or change, and only a failure toasts.
- Grouped list: `pages/timer.vue`, a `ColumnList` on the canvas: each day a heading (date, its quiet actions, its total) over a card of Task groups edited in place; an expanded group's entries sit flat in the same card, nested one step in. Period overview: `pages/index.vue`, a `SegmentedControl` and `PeriodStepper` in the header, a `StatCard` grid, then titled sections.
- Loading: a `USkeleton` in the content's shape in a container with `aria-busy="true"` and an `aria-label` (`timer-view-loading`, `pages/timer.vue`); a `UTable` takes `:loading` and an empty `#empty` slot; an action in progress is `:loading` on its button.
- Failed load: `LoadError` with `t(extractCaughtMessageKey(error, '<area>.loadError'))` and `retrying` while it reloads (`pages/projects.vue`); `:retryable="false"` for a request refused as invalid (422), such as a bad period in the URL (`pages/index.vue`). The extension builds the same `UAlert` by hand (`apps/extension/src/ui/OptionsPage.vue`).
- No results: no list is filtered or searched yet; ask before adding it. Inside a picker, one muted line (`components/RemoteIssuePicker.vue`).

Not to copy: `pages/sync/[date].vue` beyond its `UAlert` (1,200 lines of Remote Sync rules); `TrackerImportDialog`, `RemoteIssuePicker`, `TaskTitleInput` and `ProjectFormDialog`'s catalog fallback (one-of-a-kind flows).

## Content and translations

- Keys are `<area>.<camelCase>` by page or feature (`projects.deleteConfirmHeader`); a page's failed load is `<area>.loadError`. Server `messageKey`s live under `error.*`, translated by the client with `error.unexpected` as the fallback. Cancel, Save, Edit, Delete, Close, Retry and "optional" come from `common.*`; an area words only labels that name their subject ("New project").
- Use `GLOSSARY.md`'s terms, in Polish its `_Polish_` words, inflected; English writes them lowercase mid-sentence ("No projects yet"). Counts use `t(key, params, count)`, with three Polish forms, `one | few | many` (`apps/web/i18n/plural-rules.ts`).
- An empty state gives a title, one line saying what the thing is, and the action; `\n` in a message starts a new line (`EmptyState`, `AlertBody`). Write each line to its measure: a sentence ends a line, with no orphan word, and an empty state's lines are one sentence each, so the empty-state cards share a height.
- Typography: typographic apostrophes and quotes (’ “ ”) in every message; facts in one line are joined with a padded " · ". Elements a test touches get a `data-testid`.

## What to avoid

- Raw text in a template (ESLint `@intlify/vue-i18n/no-raw-text`); a native `<input>`, `<select>` or `<form @submit.prevent>` where Nuxt UI has one.
- The generic AI look:
  - Gradients (`bg-linear-*`, `bg-gradient-*`), glass and glow (`backdrop-blur-*`, a coloured `shadow-*`, `drop-shadow`): none.
  - Emoji: none; icons are Lucide.
  - Colour that means nothing: tinted tiles on every row, emerald on passive marks, red before the confirm, a wash across a whole bar.
  - A card per row in a `v-for`: records share one `UTable` or `ColumnList`; the `StatCard` grids are the one row of cards, and a group of rows (a Timer day) may be one card.
  - A surface inside a surface, or one drawn by hand (`rounded-* bg-default ring`) instead of `panel`.
  - Centred content (`text-center`, `mx-auto … items-center`): only `EmptyState`, the auth layout's heading, and a label centred in a fixed slot (`components/TimerEntryRow.vue`'s "now").

## Keeping this file current

Update it in the same pull request when a shared component, pattern, model screen or token changes, or the developer corrects how a screen is built. A line belongs here only if it changes how the next screen is built; behavior goes in `docs/behavior/`, a component's internals in its doc comment.
