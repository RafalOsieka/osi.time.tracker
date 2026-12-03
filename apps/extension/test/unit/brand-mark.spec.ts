import { expect, it } from 'vite-plus/test';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import BrandMark from '@osi/time-tracker-ui-theme/BrandMark.vue';

it('renders the brand mark as a labelled image in the primary color', async () => {
  const html = await renderToString(
    createSSRApp(BrandMark, { label: 'OSI Time Tracker', class: 'size-10' }),
  );
  expect(html).toContain('role="img"');
  expect(html).toContain('aria-label="OSI Time Tracker"');
  expect(html).toMatch(/class="[^"]*\btext-primary\b/);
  expect(html).toMatch(/class="[^"]*\bsize-10\b/);
});

it('hides the brand mark from assistive technology without a label', async () => {
  const html = await renderToString(createSSRApp(BrandMark));
  expect(html).toContain('aria-hidden="true"');
  expect(html).not.toContain('role="img"');
});
