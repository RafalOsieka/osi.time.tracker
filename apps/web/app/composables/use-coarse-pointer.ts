/**
 * Whether the primary pointer is coarse (a finger), for behaviour that differs on touch, such as
 * opening on tap what a mouse opens on hover. Server rendering and the first client render read
 * false, so hydration matches; the value follows the media query once mounted. Looks that only
 * differ use the `pointer-coarse:` variant instead.
 */
export function useCoarsePointer(): Readonly<Ref<boolean>> {
  const coarse = ref(false);
  let query: MediaQueryList | undefined;
  const update = (event: MediaQueryListEvent) => {
    coarse.value = event.matches;
  };
  onMounted(() => {
    query = window.matchMedia('(pointer: coarse)');
    coarse.value = query.matches;
    query.addEventListener('change', update);
  });
  onBeforeUnmount(() => query?.removeEventListener('change', update));
  return readonly(coarse);
}
