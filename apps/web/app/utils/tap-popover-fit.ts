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

/** Whether an overlay leaves a control whole: it covers all of it or keeps 8 px from it. */
function leavesWhole(overlay: Band, control: Band): boolean {
  const covers = overlay.top <= control.top && overlay.bottom >= control.bottom;
  const clears =
    control.top >= overlay.bottom + TAP_POPOVER_CLEARANCE_PX ||
    control.bottom <= overlay.top - TAP_POPOVER_CLEARANCE_PX;
  return covers || clears;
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
  const grown = { ...below };
  for (;;) {
    const cutBelow = controls.filter(
      (control) => !leavesWhole(grown, control) && control.bottom > grown.bottom,
    );
    if (cutBelow.length === 0) break;
    grown.bottom = Math.max(...cutBelow.map((control) => control.bottom));
  }
  return { side: 'bottom', minHeight: grown.bottom - grown.top };
}
