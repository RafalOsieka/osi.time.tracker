import type ui from '@nuxt/ui/vite';
import {
  button,
  card,
  colors,
  formField,
  input,
  modal,
  popover,
  select,
  textarea,
  tooltip,
  tv,
} from '@osi/time-tracker-ui-theme/nuxt-ui';

/**
 * Nuxt UI in plain Vue mode: explicit component imports, no router, and our own
 * light/dark state instead of the system-aware color mode. Icons are bundled at build time so the
 * extension pages never fetch them. Shared by the build (`vite.config.ts`) and the unit tests.
 *
 * The theme shared with the web app comes from `@osi/time-tracker-ui-theme/nuxt-ui`; what is here
 * is the extension's own.
 */
export const nuxtUiOptions = {
  router: false,
  colorMode: false,
  components: false,
  autoImport: false,
  dts: false,
  icon: { clientBundle: { scan: true } },
  experimental: { componentDetection: true },
  ui: {
    tv,
    colors,
    modal: { ...modal, slots: { ...modal.slots, title: 'text-base' } },
    // A warning outline reaches the 3:1 control outline.
    button: {
      ...button,
      compoundVariants: [
        ...button.compoundVariants,
        { color: 'warning', variant: 'outline', class: 'ring-warning dark:ring-warning/70' },
      ],
    },
    // One alert recipe in both themes, as in the web app: a neutral surface and body, with the
    // colour only on the edge and the icon. The icon sits on the title line, and the explanation
    // fills its measure. A body that runs past one line keeps its action below it, and a message
    // with a line break shows each part as its own short paragraph (see `AlertBody.vue`).
    alert: {
      slots: { description: 'opacity-100 text-pretty' },
      variants: {
        orientation: { horizontal: { root: 'items-start', actions: 'self-center' } },
      },
      compoundVariants: [
        {
          color: 'warning',
          variant: ['soft', 'subtle'],
          class: {
            root: 'bg-default text-default ring-amber-400/70 dark:bg-elevated dark:ring-amber-400/40',
            title: 'text-highlighted',
            icon: 'text-warning',
          },
        },
        {
          color: 'error',
          variant: ['soft', 'subtle'],
          class: {
            root: 'bg-default text-default ring-red-400/60 dark:bg-elevated dark:ring-red-400/40',
            title: 'text-highlighted',
            icon: 'text-red-600 dark:text-red-400',
          },
        },
      ],
    },
    formField,
    input,
    textarea,
    popover,
    // Badges and count chips are fully rounded pills, so a status never looks like a button.
    // Warning badges use the same amber ramp as warning alerts.
    badge: {
      variants: {
        size: {
          xs: { base: 'rounded-full' },
          sm: { base: 'rounded-full px-2' },
          md: { base: 'rounded-full px-2.5' },
          lg: { base: 'rounded-full px-3' },
          xl: { base: 'rounded-full px-3' },
        },
      },
      compoundVariants: [
        {
          color: 'warning',
          variant: 'soft',
          class: 'bg-amber-50 text-amber-700 dark:bg-amber-400/12 dark:text-amber-300',
        },
      ],
    },
    tooltip,
    select,
    toast: { slots: { root: 'dark:bg-elevated' } },
    // Toasts fit the right gutter beside the 640px setup column at desktop width, clear of its
    // row actions.
    toaster: { slots: { viewport: 'sm:w-72' } },
    card,
  },
} satisfies Parameters<typeof ui>[0];
