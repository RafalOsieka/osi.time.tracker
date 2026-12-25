<script setup lang="ts">
import { computed } from 'vue';

/**
 * An alert message whose line breaks start short paragraphs, 4px apart, so a reassurance or a
 * second instruction reads as its own sentence instead of a wrapped continuation. `emphasis`, a
 * name inside the message (an address), is drawn in semibold where it first appears.
 */
const { text, emphasis = undefined } = defineProps<{ text: string; emphasis?: string }>();

const paragraphs = computed(() => {
  let pending = emphasis;
  return text.split('\n').map((paragraph) => {
    const at = pending ? paragraph.indexOf(pending) : -1;
    if (!pending || at < 0) {
      return { before: paragraph, strong: '', after: '' };
    }
    const strong = pending;
    pending = undefined;
    return {
      before: paragraph.slice(0, at),
      strong,
      after: paragraph.slice(at + strong.length),
    };
  });
});
</script>

<template>
  <span class="flex flex-col gap-1">
    <span v-for="(paragraph, index) in paragraphs" :key="index">
      <!-- Each part in its own element, so line breaks in the template add no spaces. -->
      <span v-text="paragraph.before" />
      <strong v-if="paragraph.strong" class="font-semibold" v-text="paragraph.strong" />
      <span v-text="paragraph.after" />
    </span>
  </span>
</template>
