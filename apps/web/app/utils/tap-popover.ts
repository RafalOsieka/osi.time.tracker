/**
 * Placement of an explanation that opens on a tap under a coarse pointer (a flagged Monthly
 * timesheet value, a heatmap cell, Remote sync's state mark): 8 px from what was tapped (from its
 * pressed fill, when that reaches past it, so a caller adds the fill's spread), and kept inside the
 * page's side gutter (the dashboard panel's 24 px plus the content's 16 px from `sm`,
 * `layouts/default.vue`), so it shifts along its side before it crosses the gutter; one opened
 * inside a card adds the card's inset. Its surface is the popover shell's 16 px insets (`p-4`) in
 * `text-sm`, titled.
 */
export const TAP_POPOVER_CONTENT = {
  sideOffset: 8,
  collisionPadding: { left: 40, right: 40 },
} as const;
