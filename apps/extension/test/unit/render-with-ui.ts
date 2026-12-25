import { createSSRApp, h } from 'vue';
import type { Component } from 'vue';
import { renderToString } from 'vue/server-renderer';
import ui from '@nuxt/ui/vue-plugin';
import ExtensionApp from '../../src/ui/ExtensionApp.vue';

/** Server-renders a component inside the same Nuxt UI shell the extension pages mount. */
export function renderWithUi<Props extends object>(component: Component<Props>, props: Props) {
  const app = createSSRApp(() => h(ExtensionApp, null, { default: () => h(component, props) }));
  return renderToString(app.use(ui));
}

/**
 * Renders like `renderWithUi` into a detached element, so a spec reads what the user sees by
 * `data-testid` instead of matching markup. Needs the happy-dom environment.
 */
export async function renderElementWithUi<Props extends object>(
  component: Component<Props>,
  props: Props,
): Promise<HTMLElement> {
  const root = document.createElement('div');
  root.innerHTML = await renderWithUi(component, props);
  return root;
}

export function byTestId(root: ParentNode, testId: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

/** The element's text as read, with non-breaking spaces and line breaks collapsed. */
export function textOf(element: Element | null): string {
  return (element?.textContent ?? '').replaceAll(' ', ' ').replaceAll(/\s+/g, ' ').trim();
}
