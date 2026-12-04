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
