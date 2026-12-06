/** A vertical extent on screen in CSS pixels: an overlay's, or a control's it may cover. */
export interface Band {
  top: number;
  bottom: number;
}

/** Where a tap popover opens, and the height it grows to when it must cover a control whole. */
export interface TapPopoverFit {
  side: 'bottom' | 'top';
  minHeight?: number;
}

/** How far a tap popover keeps from a control it does not cover whole. */
export const TAP_POPOVER_CLEARANCE_PX = 8;

/** Whether an overlay keeps 8 px from a control. */
function clears(overlay: Band, control: Band): boolean {
  return (
    control.top >= overlay.bottom + TAP_POPOVER_CLEARANCE_PX ||
    control.bottom <= overlay.top - TAP_POPOVER_CLEARANCE_PX
  );
}

/** Whether an overlay leaves a control whole: it covers all of it or keeps 8 px from it. */
function leavesWhole(overlay: Band, control: Band): boolean {
  const covers = overlay.top <= control.top && overlay.bottom >= control.bottom;
  return covers || clears(overlay, control);
}

/** An overlay's band moved on past its end until it covers whole each control its end edge cuts. */
function growPast(overlay: Band, controls: readonly Band[]): Band {
  const grown = { ...overlay };
  for (;;) {
    const cut = controls.filter(
      (control) => !leavesWhole(grown, control) && control.bottom > grown.bottom,
    );
    if (cut.length === 0) return grown;
    grown.bottom = Math.max(...cut.map((control) => control.bottom));
  }
}

/**
 * Where a tap popover opens so that every control under it is covered whole or cleared by 8 px,
 * never cut: below its trigger when that holds, above it when that holds, and otherwise below,
 * grown down (`minHeight`) until it covers whole each control it would cut at its bottom edge.
 * `below` and `above` (null when it has no room there) are the popover's two candidate bands;
 * `controls` are the controls within its width, except those on the trigger's own line.
 */
export function fitTapPopover(
  below: Band,
  above: Band | null,
  controls: readonly Band[],
): TapPopoverFit {
  const holds = (band: Band) => controls.every((control) => leavesWhole(band, control));
  if (holds(below)) return { side: 'bottom' };
  if (above && holds(above)) return { side: 'top' };
  return { side: 'bottom', minHeight: growPast(below, controls).bottom - below.top };
}

/**
 * A tap popover's band over a table, its far edge (the bottom when it opens below, the top above)
 * moved on to the divider that closes the body row it would cut: at most one row of growth, and
 * none when that edge already lies on a divider or outside the body's rows, so it never runs past
 * the body's last row. `rows` are the body rows' boxes.
 */
export function endOnRowDivider(box: Band, side: TapPopoverFit['side'], rows: readonly Band[]) {
  const edge = side === 'bottom' ? box.bottom : box.top;
  const cut = rows.find((row) => row.top < edge && edge < row.bottom);
  // Built field by field: a DOMRect's sides are getters, which a spread drops.
  const band: Band = { top: box.top, bottom: box.bottom };
  if (cut && side === 'bottom') band.bottom = cut.bottom;
  if (cut && side === 'top') band.top = cut.top;
  return band;
}

/** A horizontal extent on screen in CSS pixels: a table cell's. */
export interface Span {
  left: number;
  right: number;
}

/**
 * A tap popover's right edge over a table, moved on to the edge of the cell it would cut in the rows
 * it covers: at most one column of growth, and none when that edge already lies between cells or
 * the cell's edge lies past `limit` (the table's frame or the page gutter). `cells` are the covered
 * rows' cell boxes.
 */
export function endOnColumnEdge(right: number, cells: readonly Span[], limit: number): number {
  const cut = cells.filter((cell) => cell.left < right && right < cell.right);
  if (cut.length === 0) return right;
  const edge = Math.max(...cut.map((cell) => cell.right));
  return edge <= limit ? edge : right;
}
