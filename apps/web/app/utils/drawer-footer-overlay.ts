/** The gap between a sidebar-footer trigger, or the drawer footer's divider, and its overlay. */
export const SIDEBAR_FOOTER_OVERLAY_GAP_PX = 8;

/**
 * The side offset of a menu or popover that opens above a trigger in the drawer's footer under a
 * coarse pointer (the account menu, the Browser extension popover): it ends 8 px above the
 * footer's top divider, not 8 px above the trigger, so its edge never fuses with the divider.
 * Measured on open, from the trigger's top to the footer's.
 */
export function drawerFooterOverlayOffset(trigger: HTMLElement): number {
  const footer = trigger.closest('[data-slot="footer"]');
  if (!footer) return SIDEBAR_FOOTER_OVERLAY_GAP_PX;
  const inset = trigger.getBoundingClientRect().top - footer.getBoundingClientRect().top;
  return Math.max(0, inset) + SIDEBAR_FOOTER_OVERLAY_GAP_PX;
}
