/**
 * How much shorter than the layout viewport the visible part of the page must be to count as an
 * on-screen keyboard (a pinch zoom shrinks the visible part too, but `scale` undoes it).
 */
const KEYBOARD_MIN_PX = 120;

/**
 * Tracks the visible part of the page (`window.visualViewport`), which an on-screen keyboard
 * shortens while the layout viewport stays: `--visible-top` and `--visible-height` on `<html>`, and
 * `data-keyboard` while the keyboard is up, so overlays on a touch phone stay above it (form dialogs
 * in `app.config.ts`, `RemoteIssuePicker`). When the keyboard rises, a focused field inside a dialog
 * or popover is scrolled back into view, since the overlay shrank under it. Call once, from the
 * default layout.
 */
export function useVisibleViewport(): void {
  let stop: (() => void) | undefined;
  onMounted(() => {
    const viewport = window.visualViewport;
    if (!viewport) {
      return;
    }
    const root = document.documentElement;
    let keyboard = false;
    const update = () => {
      root.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
      root.style.setProperty('--visible-height', `${viewport.height}px`);
      const up = window.innerHeight - viewport.height * viewport.scale > KEYBOARD_MIN_PX;
      root.toggleAttribute('data-keyboard', up);
      if (up && !keyboard) {
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && focused.closest('[role="dialog"]')) {
          requestAnimationFrame(() => focused.scrollIntoView({ block: 'nearest' }));
        }
      }
      keyboard = up;
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    stop = () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--visible-top');
      root.style.removeProperty('--visible-height');
      root.removeAttribute('data-keyboard');
    };
  });
  onBeforeUnmount(() => stop?.());
}
