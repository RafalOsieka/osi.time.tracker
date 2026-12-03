<!--
  A run of rows in a `ColumnList` on the canvas (`surface="canvas"`), drawn as a card of its own: a
  `panel` behind the rows that reaches the list's 16px side inset, so the rows keep the list's
  columns and their text lines up with headings on the canvas. The card's edge closes the run, so
  its last row or detail block drops its divider.
-->
<template>
  <div
    class="relative isolate col-span-full grid grid-cols-subgrid *:last:border-b-0 before:absolute before:-inset-x-4 before:inset-y-0 before:-z-1 before:panel @max-[40rem]/list:block"
  >
    <slot />
  </div>
</template>
