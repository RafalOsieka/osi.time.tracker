<!--
  The expanded detail block under a `joined` ColumnRow: groups its `sub`/`label` rows on the list's
  columns, flat on the same card as the row above. An inset hairline from the first text column
  (`--text-start`, set by `ColumnList`) opens it, and the full-width divider below closes it, as a
  row's would. As the card's last item it has no divider (the card's edge closes it).
-->
<template>
  <div
    role="rowgroup"
    class="relative col-span-full grid grid-cols-subgrid border-b border-default py-1 before:absolute before:start-(--text-start) before:end-0 before:top-0 before:border-t before:border-default @max-[40rem]/list:block @max-[40rem]/list:before:start-0"
  >
    <slot />
  </div>
</template>
