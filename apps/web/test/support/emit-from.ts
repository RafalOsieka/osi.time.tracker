import type { VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';

/**
 * Emits `event` from a found component, as its real counterpart would, and waits for Vue to
 * react. Stubs are plain objects, so their own `vm.$emit` is untyped.
 */
export async function emitFrom(
  wrapper: VueWrapper,
  event: string,
  ...args: Array<unknown>
): Promise<void> {
  wrapper.vm.$emit(event, ...args);
  await nextTick();
}
