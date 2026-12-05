/** A vertical extent on screen in CSS pixels: an overlay's, or a control's it may cover. */
export interface Band {
  top: number;
  bottom: number;
}

/** An extent on screen in CSS pixels on both axes: an overlay's, or a value's it may cover. */
export interface Rect extends Band {
  left: number;
  right: number;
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

/** Whether an overlay covers a value whole on both axes. */
function contains(overlay: Rect, value: Rect): boolean {
  return (
    overlay.top <= value.top &&
    overlay.bottom >= value.bottom &&
    overlay.left <= value.left &&
    overlay.right >= value.right
  );
}

/**
 * The size a tap popover that opens below a table value, start-aligned with it, grows to so that
 * no value under it is cut: down until it covers whole each value its bottom edge cuts, and
 * across until it covers whole each value its end edge cuts in the rows it then spans. A covered
 * value counts as covered only if the rounded corners (`radius`) cover it too, so a value within
 * the radius of a bottom corner moves the bottom edge on by the radius, and one within the radius
 * of the top end corner the end edge. A value it clears by 8 px stays clear, so a popover that
 * already ends above a row keeps its own size.
 * `values` are the visible values, except those on the tapped value's row.
 */
export function growTapPopover(box: Rect, values: readonly Rect[], radius = 0) {
  const across = (rect: Rect): Band => ({ top: rect.left, bottom: rect.right });
  // Copied field by field: a DOMRect's sides are getters, which a spread drops.
  const grown = { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
  for (;;) {
    const inColumns = values.filter((value) => !clears(across(grown), across(value)));
    let bottom = growPast(grown, inColumns).bottom;
    const inRows = values.filter((value) => !clears({ top: grown.top, bottom }, value));
    let right = growPast(across(grown), inRows.map(across)).bottom;
    if (bottom === grown.bottom && right === grown.right) {
      const covered = values.filter((value) => contains(grown, value));
      const inEndColumns = (value: Rect) => value.right > grown.right - radius;
      const underBottomCorner = covered.some(
        (value) =>
          value.bottom > grown.bottom - radius &&
          (value.left < grown.left + radius || inEndColumns(value)),
      );
      const underTopEndCorner = covered.some(
        (value) => value.top < grown.top + radius && inEndColumns(value),
      );
      if (underBottomCorner) bottom += radius;
      if (underTopEndCorner) right += radius;
      if (!underBottomCorner && !underTopEndCorner) break;
    }
    grown.bottom = bottom;
    grown.right = right;
  }
  return { width: grown.right - grown.left, height: grown.bottom - grown.top };
}
