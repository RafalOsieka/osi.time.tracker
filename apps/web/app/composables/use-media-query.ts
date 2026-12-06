/** A phone: below Tailwind's `sm` (640 px), the width the `max-sm:` variant matches. */
export const PHONE_MEDIA_QUERY = '(max-width: 639.98px)';
/** A finger as the primary pointer, at any width: `pointer-coarse:` in script. */
export const COARSE_POINTER_MEDIA_QUERY = '(pointer: coarse)';
/** A phone held by a finger: `max-sm:pointer-coarse:` in script. */
export const TOUCH_PHONE_MEDIA_QUERY = `${PHONE_MEDIA_QUERY} and ${COARSE_POINTER_MEDIA_QUERY}`;

/**
 * Whether a media query matches, for behaviour that differs by device, such as where an overlay
 * opens. Server rendering and the first client render read false, so hydration matches; the value
 * follows the query once mounted. Looks that only differ use Tailwind variants instead.
 */
export function useMediaQuery(query: string): Readonly<Ref<boolean>> {
  const matches = ref(false);
  let list: MediaQueryList | undefined;
  const update = (event: MediaQueryListEvent) => {
    matches.value = event.matches;
  };
  onMounted(() => {
    list = window.matchMedia(query);
    matches.value = list.matches;
    list.addEventListener('change', update);
  });
  onBeforeUnmount(() => list?.removeEventListener('change', update));
  return readonly(matches);
}
