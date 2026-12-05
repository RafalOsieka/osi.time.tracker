/**
 * The one pressed look of a sidebar-footer trigger (the account control and the extension status)
 * while its menu or popover is open, in the sidebar and the drawer alike: the accented step, no
 * outline, on the same corner for both triggers. One step reads on every surface under it: on the
 * canvas 1.15:1 in light and 1.92:1 in dark, on the drawer 1.26:1 in light (white) and 1.48:1 in
 * dark (the elevated layer), where the elevated fill would vanish on the light canvas and the dark
 * drawer. The emerald wash stays for the current page.
 */
export const SIDEBAR_FOOTER_PRESSED_CLASS = 'rounded-md data-[state=open]:bg-accented';
