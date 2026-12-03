/** Layout box used for overflow measurement. `HTMLElement` is assignable. */
export type OverflowHost = {
  tagName: string;
  scrollWidth: number;
  clientWidth: number;
  querySelector(selectors: string): OverflowHost | null;
};

function isFormTextControl(el: OverflowHost): boolean {
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
}

/**
 * True when the element's text is wider than its box. A wrapper is measured by its nested input or
 * textarea, or by a nested element marked `data-overflow-text` (the truncating part of a link that
 * keeps an icon outside its text).
 */
export function isTextOverflowing(host: OverflowHost, slackPx = 1): boolean {
  const nested = host.querySelector('input, textarea, [data-overflow-text]');
  const el = isFormTextControl(host) ? host : (nested ?? host);
  return el.scrollWidth > el.clientWidth + slackPx;
}
