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
function growPast(overlay: Band, controls: ReadonlyArray<Band>): Band {
  const grown = { ...overlay };
  for (;;) {
    const cut = controls.filter(
      (control) => !leavesWhole(grown, control) && control.bottom > grown.bottom,
    );
    if (cut.length === 0) {
      return grown;
    }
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
  controls: ReadonlyArray<Band>,
): TapPopoverFit {
  const holds = (band: Band) => controls.every((control) => leavesWhole(band, control));
  if (holds(below)) {
    return { side: 'bottom' };
  }
  if (above && holds(above)) {
    return { side: 'top' };
  }
  return { side: 'bottom', minHeight: growPast(below, controls).bottom - below.top };
}

/**
 * A tap popover's band over a table, its far edge (the bottom when it opens below, the top above)
 * moved on to the divider that closes the body row it would cut: at most one row of growth, and
 * none when that edge already lies on a divider or outside the body's rows, so it never runs past
 * the body's last row. `rows` are the body rows' boxes.
 */
export function endOnRowDivider(box: Band, side: TapPopoverFit['side'], rows: ReadonlyArray<Band>) {
  const edge = side === 'bottom' ? box.bottom : box.top;
  const cut = rows.find((row) => row.top < edge && edge < row.bottom);
  // Built field by field: a DOMRect's sides are getters, which a spread drops.
  const band: Band = { top: box.top, bottom: box.bottom };
  if (cut && side === 'bottom') {
    band.bottom = cut.bottom;
  }
  if (cut && side === 'top') {
    band.top = cut.top;
  }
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
export function endOnColumnEdge(right: number, cells: ReadonlyArray<Span>, limit: number): number {
  const cut = cells.filter((cell) => cell.left < right && right < cell.right);
  if (cut.length === 0) {
    return right;
  }
  const edge = Math.max(...cut.map((cell) => cell.right));
  return edge <= limit ? edge : right;
}

/** Where a tap popover over a heatmap's rows opens: its side, distance from the cell and height. */
export interface RowsFit {
  side: 'bottom' | 'top';
  sideOffset: number;
  height: number;
}

/**
 * A tap popover beside a heatmap row of cells (a phone's Daily rhythm hour): it starts in the middle
 * of the gap next to the tapped row and opens away from it, below when it fits before `limits.bottom`
 * (the legend's clearance), else above when it fits after `limits.top` (under the axis labels); null
 * when neither fits. Its far edge stays where it falls when that is in a gap between rows or in the
 * outer gap past the last row, and otherwise grows to the middle of the next gap (the outer one only
 * half a row gap past the cells, and never past its limit), so no row shows in part. `rows` are each
 * row's cells, top to bottom.
 */
export function fitAcrossRows(
  rows: ReadonlyArray<Band>,
  tapped: number,
  height: number,
  limits: Band,
): RowsFit | null {
  const below = fitAway(rows, tapped, height, limits.bottom);
  if (below) {
    return { side: 'bottom', ...below };
  }
  // Above is below in mirrored coordinates: the rows reversed, every position negated.
  const mirrored = rows.map((row) => ({ top: -row.bottom, bottom: -row.top })).reverse();
  const above = fitAway(mirrored, rows.length - 1 - tapped, height, -limits.top);
  return above ? { side: 'top', ...above } : null;
}

/** `fitAcrossRows` below the tapped row, up to `limit`. */
function fitAway(rows: ReadonlyArray<Band>, tapped: number, height: number, limit: number) {
  const row = rows[tapped];
  const last = rows.at(-1);
  if (!row || !last) {
    return null;
  }
  const first = rows[0];
  const second = rows[1];
  const rowGap = first && second ? second.top - first.bottom : 0;
  const start = row.bottom + rowGap / 2;
  const gaps: Array<Band> = [
    ...rows.slice(tapped + 1).map((next, index) => ({
      top: rows[tapped + index]?.bottom ?? next.top,
      bottom: next.top,
    })),
    { top: last.bottom, bottom: limit },
  ];
  let end = start + height;
  if (!gaps.some((gap) => gap.top <= end && end <= gap.bottom)) {
    const next = gaps.find((gap) => gap.top > end);
    if (!next) {
      return null;
    }
    end = Math.min(next.top + rowGap / 2, next.bottom);
  }
  return end <= limit && end >= start + height
    ? { sideOffset: rowGap / 2, height: end - start }
    : null;
}
