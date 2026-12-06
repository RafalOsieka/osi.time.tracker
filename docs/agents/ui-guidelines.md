# UI guidelines

Read in full before building or changing a screen. Paths start at `apps/web/app/` unless they start with `apps/`, `packages/` or `docs/`. Component behavior is in `docs/behavior/ui-*.md`, a component's own measurements in its doc comment; this file says what to pick and how a screen is put together.

## Before you start

- Two apps have a UI, both Nuxt UI 4, Tailwind 4 and Lucide: `apps/web` (Nuxt, auto-imports) and `apps/extension` (plain Vue, see Extension). What both show is in `packages/ui-theme` (`@osi/time-tracker-ui-theme/<file>`): tokens (`theme.css`), the Nuxt UI theme (`nuxt-ui.ts`), recipes (`recipes.ts`), `BrandMark`, `TrackerTypeMark`. A package component imports nothing from Nuxt UI (it would load a second copy).
- Use an existing component and copy markup only from the model screens named here. A missing component, variant, colour, size or spacing is a question for the developer, never a one-off in the screen.
- Check the result with the screenshot capture in `AGENTS.md`'s Design reviews; a new screen or state gets an entry in `apps/screenshots/src/screens.ts` (`extension-screens.ts`). Without the environment, say the screen is unchecked.

## Shape

- Layouts: `default` for signed-in pages, `auth` (`definePageMeta({ layout: 'auth' })`) for signed-out ones (`pages/login.vue`).
- A new page sets `usePageTitle` and gets a navigation item in `components/AppSidebar.vue` (`nav.<area>`) and scenarios in `docs/behavior/ui-shell.md` and `ui-routing.md`; its route and icon are the developer's call, and its `EmptyState` reuses that icon.
- A page is a `space-y-6` column (block flow, so a wide table or heatmap scrolls inside its panel instead of widening the page) opening with `PageHeader`, or on a list page `ListHeader`; page controls (`PeriodStepper`, `SegmentedControl`) go in its slot (`pages/index.vue`), a line about the whole page in its `#subtitle` (`pages/profile.vue`).
- Each block is one surface on the canvas: `panel` (`packages/ui-theme/src/theme.css`) for data, on a `UTable` as `:ui="{ root: 'panel' }"` and built into `ColumnList` and `StatCard`; `UCard` for a group of form fields; `StatCard`s (one summary figure each) in a `grid gap-4 sm:grid-cols-3`.
- A section's title sits on the canvas above its card, `text-base font-semibold`, with one muted line under it; two sections side by side both have the line, so their cards start level (`pages/index.vue`).
- A two-part page splits into two columns from `md:` (`pages/reports/client.vue`).

## Components

The headers, states and dialogs are under Shape and Patterns and states; the rest:

- Records: `UTable` for a flat list in fixed columns (`pages/projects.vue`); `ColumnList` and its `Column*` parts for rows that group, expand and edit in place, `ColumnSection` making each group (a day) its own card (`pages/timer.vue`). `RowActions` holds Edit, Delete and one extra labelled action at a row's end.
- Choices: `SegmentedControl` for one of a few views in a header (Week, Month, Year) or a picker's search mode (`floating` on an overlay); `URadioGroup`, `USelect` or, for long lists, `USelectMenu` `searchable` for a choice in a form; in a row, `UButton` + `UPopover :modal="false"` as a `row-field` (`components/TimerTaskGroup.vue`), since a `USelect`'s overlay eats the row's first click.
- Values: `UInputDate` (`range`), `TimeField` and `DurationInput` (`components/TimerAddEntryDialog.vue`), `TimeZoneNote` for the zone of a form's clock times; `InlineEditText` for click-to-edit text in a row; `OverflowTooltip` around a value that may be cut short, never shortened by hand.
- `UTooltip` names an icon-only control (with a matching `aria-label`) or says why a control is disabled. `UAlert` `warning` `subtle` explains a condition the page depends on (Trackers that did not answer), `rounded-xl` on the canvas.
- Marks: `TrackerTypeMark` before a Tracker's or Project's name, `BrandMark` (with `label` when no name sits beside it).

Components not listed belong to one screen (`Dashboard*`, `Timer*`, `Sync*`, `TaskTitleInput`, `RemoteIssuePicker`, the dialogs, `App*`); reuse one only for what it already shows.

## How to choose

- Buttons: the main action is `primary` solid, one per view (`ListHeader`'s create, a dialog's submit, `EmptyState`'s call to action, which makes the header button `quiet`); one that cannot run yet stays in place, disabled. Secondary actions (Cancel, Retry) are `neutral` `outline`; quiet and icon-only actions in a header, toolbar or row `neutral` `ghost`.
- Pressed: while its dialog, menu or popover is open a trigger shows a fill on its visible shape (`:pressed`, `aria-expanded`), never an underline or a colour alone; the focus ring is for keyboard focus. A solid button takes `PRESSED_SOLID_CLASS` (`utils/pressed-trigger.ts`), the `quiet` `ListHeader` button adds a primary inset ring; a row action the neutral fill of `RowActions`, Delete included (red belongs to the confirm); a sidebar-footer trigger `SIDEBAR_FOOTER_PRESSED_CLASS`, since emerald there means the current page; an in-content trigger that acts on data (Link issue, a flagged value) `bg-touch-pressed` (`assets/css/main.css`).
- Row actions stay quiet so the values lead (`RowActions`); a row's one extra action is a small `neutral` `soft` pill ("Import history", `pages/trackers.vue`). One action has one label everywhere. A lone icon-only Delete beside a form field is an `error` `soft` `square` (`pages/reports/client.vue`).
- Stop is not destructive (the Time entry is kept): `primary`, never red (`components/AppTimer.vue`).
- Fields: a form field keeps its 3:1 outline at rest; a field inside a table row is quiet (`row-field`, `assets/css/main.css`). Pills are for actions only; a field or a picker trigger takes the field corner.
- Data loads with `useAsyncData` and `useRequestFetch()`, so server rendering sends the session; changes go through `useNuxtApp().$csrfFetch`.
- Errors: a field's own problem under the field (`UFormField :error`, a server error tied to it too), an action's failure in a toast (`useAppToast()`), a failed load in `LoadError`.
- Nothing to show: `EmptyState` (a card with one call to action) when the user has never made one, naming its action as the header button does; one `text-muted` line in place of the content when only the chosen period or day is empty. In a table, an empty figure is a muted "–" (a totals row keeps `0:00`), and a mark that only repeats what the row shows is left out (a count of one).

## Styles

- Text: `text-highlighted` titles, values, a table's first column; `text-default` body; `text-toned` a confirmation's description; `text-muted` secondary lines, help, captions; `text-dimmed` zeros, placeholders.
- Surfaces: `bg-selected` marks the selected item; `bg-wash` an icon chip, `bg-wash/60` a list mark; `bg-attention` with `ring-attention-edge` a note that needs attention (`components/DashboardExportBacklog.vue`); `bg-elevated` and `bg-accented` floating surfaces and pressed fills. `border-default` for dividers and edges, `border-accented` for control outlines (3:1).
- Meaning: colour is spent on few things. `primary` (emerald) the main action, links, selection, focus and the Running time entry; `success` is the same emerald, told apart by its icon and word, never by a second green; `error` a destructive confirm and a refusal, not row icons at rest; `warning` what needs attention, once per problem (a failure the page's alert names is not marked again on its rows, and the alert holds the one Retry); `neutral` the rest, passive marks included. Charts use `chart-*`, heatmaps `heat-*`.
- Colours come only from tokens (ESLint: `tools/eslint/theme-colours.mjs`); a missing colour is a new token, asked for first.
- Sizes: the Tailwind scale plus `text-caption` (13 px: captions, figure labels, secondary row text) and `text-title` (a page's `h1`); a new size is a `--text-*` token in `theme.css` and in `tv` in `nuxt-ui.ts` (without it Nuxt UI drops the class). Icons are Lucide at `size-4` or `size-5`.
- Figures: durations and numbers are `tabular-nums`, regular in a table's rows and semibold only as totals. A duration is `h:mm` (`formatReportDuration`); only the Running time entry adds seconds (`0:47:06`, `formatDuration`). Days go through `utils/format-day-heading.ts` (the current year left out), clock times in 24 hours.
- Don't repeat what the theme sets: pill buttons, corners, the table's header and rows, the dialog shell, overlay surfaces in both themes, menu highlights, the alert look, button tints, 44 px controls under a coarse pointer. A token or Nuxt UI setting both apps use goes in `packages/ui-theme`; one app's own in its `main.css` and `app.config.ts` (`apps/extension/nuxt-ui.options.ts`).

## Patterns and states

- List page: `pages/projects.vue`. `ListHeader`, then `LoadError`, `EmptyState` or the `UTable` with `RowActions`; the form dialog. `isEmpty` waits for the load and stays false after a failed one. Delete: `RowActions` → `useAppConfirm({ title, description, emphasis: <name>, confirmLabel, cancelLabel })` → `$csrfFetch` `DELETE` → refresh → `toast.success`, or `toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')))`.
- Form dialog: `components/TrackerFormDialog.vue`. `UModal` with `title`, `v-model:open`, `@saved`; first focus through `focusFormDialog` (`utils/dialog-focus.ts`); `UForm :validate` with `validateSchemaWithI18n(state, <shared zod schema>, t)`; `class="w-full"` controls; "optional" in a field's `hint`; `FormDialogFooter` inside the form; a toast after saving.
- Confirmation: `useAppConfirm()` before a delete or anything irreversible, never a `UModal` of the screen's own; one with its own content takes `CONFIRM_DIALOG_UI` (`utils/confirm-dialog-ui.ts`). The confirm is the only control in colour.
- Multi-step dialog: the step is a muted caption under the title ("Step 1 of 4 · Period", `components/TrackerImportDialog.vue`), not an icon stepper.
- Popover: 16 px insets, a semibold title, content, actions on their own right-aligned row (`components/AppTimer.vue`'s start editor). It opens 8 px from its trigger, a picker anchored to its row 4 px past the row (`components/RemoteIssuePicker.vue`). An overlay's edge covers a control whole or clears it (`utils/tap-popover-fit.ts`). A hand-built option list highlights with a fill, in regular weight; a chosen value takes a trailing primary check.
- Settings page: `pages/profile.vue`. Rows of a heading and one description line beside a `UCard` of fields; each field saves on blur or change, and only a failure toasts.
- Grouped list: `pages/timer.vue`, each day a heading (date, its quiet actions, its total) over a card of Task groups edited in place. Period overview: `pages/index.vue`, a `SegmentedControl` and `PeriodStepper` in the header, a `StatCard` grid, then titled sections.
- Loading: a `USkeleton` in the content's shape in a container with `aria-busy="true"` and an `aria-label` (`pages/timer.vue`); a `UTable` takes `:loading` and an empty `#empty` slot; an action in progress is `:loading` on its button.
- Failed load: `LoadError` with `t(extractCaughtMessageKey(error, '<area>.loadError'))` and `retrying` while it reloads; `:retryable="false"` for a request refused as invalid (422), such as a bad period in the URL (`pages/index.vue`).
- No results: no list is filtered or searched yet; ask before adding it. Inside a picker, one muted line.

Not to copy: `pages/sync/[date].vue` beyond its `UAlert`; `TrackerImportDialog`, `RemoteIssuePicker`, `TaskTitleInput` and `ProjectFormDialog`'s catalog fallback (one-of-a-kind flows).

## Small screens and touch

Width decides the layout, the primary pointer decides the density (`pointer-coarse:`), so a narrow window with a mouse keeps the desktop density.

- Below `lg:` a desktop width cap gives way. A table's figure and action columns size to their content and its text column takes the rest; no list scrolls sideways at tablet width. A `ColumnList` reflows by its columns' `narrow` and `medium` placements (`pages/sync/[date].vue`).
- A row folds before it squeezes: a column that cannot hold its content, or would hold only an icon or a short state, becomes its neighbour's muted second line (`pages/trackers.vue`). Figures and actions centre on the name's first line; a name wraps (`text-pretty`) to at most two lines before it truncates.
- On a phone (below `sm:`) one 16 px gutter holds the page, and every signed-in card takes a 16 px inset. A wide table scrolls inside its card with its identifying columns pinned (`pages/reports/monthly.vue`); a chart or heatmap fits the card before it scrolls, its labels thinning out rather than clipping, and a panel that scrolls says so in a muted "Swipe…" line (`components/DashboardHeatmap.vue`). `StatCard`s sit two to a row. An alert's action goes under its copy.
- On a phone the top bar's running pill shows no Project at rest and no second line; the Project shows only while the Task field has focus (the developer's call; `components/AppTimer.vue`).
- Under a coarse pointer every control a finger hits is a 44 × 44 px target: a quiet icon button or text link keeps its look and takes `touch-target` (`packages/ui-theme/src/theme.css`), a `ColumnList` column `touchTarget`, a checkbox or radio is one target with its label. Targets never overlap or cover a value and stay inside their container's padding, 8 px apart in a row and between stacked fields, 12 px between header controls (`components/sync/SyncDayRow.vue`). A labelled pill takes `TOUCH_PILL_CLASS`, a dialog's footer pills `DIALOG_ACTION_CLASS` (`utils/dialog-actions.ts`).
- Hover is not an input on touch: what a hover explains opens on tap in a tap popover (`utils/tap-popover.ts`, `components/ReportFlaggedValue.vue`), titled with the name the legend or the state uses, its explanation muted under it. Copy that names the input renders both variants, switched by `pointer-coarse:`.
- Overlays: a picker with a search field opens above its trigger, clear of the keyboard (`components/RemoteIssuePicker.vue`); a popover whose fields are optional opens focused on itself (`components/AppTimer.vue`); one from the drawer's footer uses `utils/drawer-footer-overlay.ts`.

## Extension

The rules above hold here too; this section adds what differs. Files are in `apps/extension/src/ui/`.

- Plain Vue: import each Nuxt UI component (`@nuxt/ui/components/Button.vue`), mount pages with `mountPage`, translate with `useExtensionI18n()`; its own recipes are in `recipes.ts`.
- The popup is a `w-90 max-h-150` column of header, scrolling canvas and footer (`PopupPage.vue`); the setup page one `max-w-2xl` column of the web app's sections, the add pill at the end of the title line and an add form in its own card under its list (`OptionsPage.vue`).
- A list row leads with one stone tile (`TrackerTypeMark`, `WebsiteMark`) on the address line, its actions on that line, its state lines `NoAccessLine` and `ActivityLine`; its remove is `RowRemoveButton`. An alert's paragraphs go through `AlertBody`.
- No amber or leading-icon button: an override ("Approve despite HTTP") is a neutral outline pill. A pill that reveals a form says "Add …"; "Approve …" labels only what starts the browser's permission prompt. The popup's header status is an icon and a caption, never a pill, and stays neutral like the rows: the attention alert carries the amber.
- Copy names the address the user acts on in semibold, keeping `http://` where the user decides on it. A checklist step emphasises what to act on only while it is the current step. Polish relative times are short in the popup („4 min temu”), long on the setup page.

## Content and translations

- Keys are `<area>.<camelCase>` by page or feature (`projects.deleteConfirmHeader`); a page's failed load is `<area>.loadError`. Server `messageKey`s live under `error.*`, translated by the client with `error.unexpected` as the fallback. Cancel, Save, Edit, Delete, Close, Retry and "optional" come from `common.*`; an area words only labels that name their subject ("New project").
- Use `GLOSSARY.md`'s terms, in Polish its `_Polish_` words, inflected; English writes them lowercase mid-sentence ("No projects yet"). Counts use `t(key, params, count)`, with three Polish forms, `one | few | many` (`apps/web/i18n/plural-rules.ts`).
- Polish is written to the English measure: a caption, pill, column label or empty-state line fits where the English one does, by shorter Polish first ("Wysłane"), then by a layout that holds in both locales. Help speaks to the user, in the second person or with a real subject, never a subjectless verb calqued from English; purpose clauses take "aby"; copy promises nothing the product does not do. In `pl.json` a one- or two-letter word (a, i, o, u, w, z, ze, we, do, na, od, po) takes a non-breaking space after it, as does a phrase that reads as one unit ("wpisy czasu"). A date that stands alone (a heading, a cell, a field value) takes `standaloneDate` (`utils/calendar-format.ts`).
- An empty state gives a title, one sentence saying what the thing is, and the action. A sentence ends a line, with no orphan word; `\n` in a message starts a new line (in an overlay, only below `sm:`), so help in an overlay on a phone breaks at a sentence, then a clause.
- Typography: typographic apostrophes and quotes (’ “ ”, in Polish „ ”) in every message; facts in one line are joined with a padded " · ".

## What to avoid

The generic AI look:

- Gradients, glass and glow (`backdrop-blur-*`, a coloured `shadow-*`, `drop-shadow`); emoji.
- Colour that means nothing: tinted tiles on every row, emerald on passive marks, red before the confirm, a wash across a whole bar.
- A card per row in a `v-for`: records share one `UTable` or `ColumnList`; the `StatCard` grids are the one row of cards, and a group of rows (a Timer day) may be one card.
- A surface inside a surface, or one drawn by hand (`rounded-* bg-default ring`) instead of `panel`.
- Centred content: only `EmptyState`, the auth layout's heading, and a label centred in a fixed slot (`components/TimerEntryRow.vue`'s "now").

## Keeping this file current

Update it in the same pull request when a shared component, pattern, model screen or token changes, or the developer corrects how a screen is built. A line belongs here only if it changes how the next screen is built; behavior goes in `docs/behavior/`, a component's internals in its doc comment.
