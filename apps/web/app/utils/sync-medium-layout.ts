import type { CellPlacement } from '~/components/ColumnCell.vue';

/**
 * Remote sync's medium layout (`ColumnDefinition.medium`) on its eight columns (expand, state,
 * title, issue, activity, tracked, toSend, actions): the cells and captions that leave their
 * desktop place. The Issue runs across line 1 to the Export duration's edge; the Activity starts
 * line 2 under the Export comment, with Tracked time and the Export duration at its end.
 */
export const SYNC_MEDIUM = {
  issue: { col: [4, 8], row: 1 },
  activity: { col: [3, 4], row: 2 },
  tracked: { col: [6, 7], row: 2 },
  toSend: { col: [7, 8], row: 2 },
} as const satisfies Record<string, CellPlacement>;

/**
 * Remote sync's narrow layout (a phone) on its four narrow tracks (the chevron, the text, the
 * durations, the actions): line 1 the chevron and the Export comment across to the durations'
 * edge; line 2 the state mark under the chevron, then the issue across to the durations' edge,
 * Tracked time at its end; line 3 the Activity, then the Export duration. The caption band above
 * the rows labels the same lanes (Tracked time on its own track).
 */
export const SYNC_NARROW = {
  expand: { col: [1, 2], row: 1 },
  state: { col: [1, 2], row: 2 },
  title: { col: [2, 4], row: 1 },
  issue: { col: [2, 4], row: 2 },
  issueCaption: { col: [2, 3], row: 2 },
  activity: { col: [2, 3], row: 3 },
  tracked: { col: [3, 4], row: 2 },
  toSend: { col: [3, 4], row: 3 },
  actions: { col: [4, 5], row: 1 },
} as const satisfies Record<string, CellPlacement>;
