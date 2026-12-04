<script setup lang="ts">
const {
  expanded = undefined,
  detailsId = undefined,
  kind = 'row',
  joined = false,
} = defineProps<{
  expanded?: boolean;
  detailsId?: string;
  /**
   * `row` is a top-level list row with a divider; `heading` one without (a day heading on the
   * canvas above its `ColumnSection`). `sub` and `label` sit inside an expanded detail block
   * (`ColumnDetail`): no divider, tighter height (32px, room for a 28px action tile), and `label`
   * is the small section heading. Under a coarse pointer rows grow to hold 44px targets: a `row`
   * with fields in it to about 56px, a `sub` row to 44px, so its action's hit area never reaches
   * the next row's.
   */
  kind?: 'row' | 'heading' | 'sub' | 'label';
  /** The row's detail block follows it and draws the divider instead. */
  joined?: boolean;
}>();

const kindClass = {
  row: 'min-h-11 py-1 pointer-coarse:py-1.5 @max-[40rem]/list:py-1.5',
  heading: 'min-h-11 py-1 @max-[40rem]/list:py-1.5',
  sub: 'min-h-8 pointer-coarse:min-h-11 text-sm text-muted',
  label: 'min-h-6 pt-1.5 text-xs font-medium text-dimmed',
} as const;
</script>

<template>
  <div
    role="row"
    :aria-expanded="expanded"
    :aria-controls="detailsId"
    class="col-span-full grid min-w-0 grid-cols-subgrid items-center gap-y-1 @max-[40rem]/list:grid-cols-(--narrow-cols) @max-[40rem]/list:gap-x-2 @max-[40rem]/list:gap-y-0"
    :class="[kindClass[kind], kind === 'row' && !joined && 'border-b border-default']"
  >
    <slot />
  </div>
</template>
