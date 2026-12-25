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
  if (!footer) {
    return SIDEBAR_FOOTER_OVERLAY_GAP_PX;
  }
  const inset = trigger.getBoundingClientRect().top - footer.getBoundingClientRect().top;
  return Math.max(0, inset) + SIDEBAR_FOOTER_OVERLAY_GAP_PX;
}

/**
 * The surface of an overlay opened from the drawer, in dark only: the drawer is itself on the
 * elevated layer there, so its menu and popover take the next step up (`accented`) and stay apart
 * from it by more than their outline. Their edge and dividers (the floating surface draws them in
 * the accented tone) move one step up too, to the accented border, so they still show.
 */
export const DRAWER_OVERLAY_DARK_CLASS =
  'dark:bg-accented dark:[--ui-border:var(--ui-border-accented)]';
