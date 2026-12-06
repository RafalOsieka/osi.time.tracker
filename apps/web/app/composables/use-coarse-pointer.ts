/**
 * Whether the primary pointer is coarse (a finger), for behaviour that differs on touch, such as
 * opening on tap what a mouse opens on hover (`useMediaQuery`: false until mounted). Looks that
 * only differ use the `pointer-coarse:` variant instead.
 */
export function useCoarsePointer(): Readonly<Ref<boolean>> {
  return useMediaQuery(COARSE_POINTER_MEDIA_QUERY);
}
