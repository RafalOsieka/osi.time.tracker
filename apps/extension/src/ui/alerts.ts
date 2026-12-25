import type { MessageParams } from '../i18n/translate.js';
import type { MissingAccess } from './extension-status.js';

type Translate = (key: string, params?: MessageParams) => string;

/** The short title above each error's explanation; anything unlisted is a change that failed. */
const ERROR_TITLES = new Map([
  ['approvals.loadFailed', 'approvals.loadFailedTitle'],
  ['approvals.denied', 'approvals.deniedTitle'],
  ['approvals.setupFailed', 'approvals.setupFailedTitle'],
  ['approvals.websiteRequired', 'approvals.websiteRequiredTitle'],
]);

export function errorTitleKey(errorKey: string): string {
  return ERROR_TITLES.get(errorKey) ?? 'approvals.changeFailedTitle';
}

/**
 * The missing-access alert: its title says what kind of approval lost access, its body names it
 * (`emphasis`, the address or addresses drawn in semibold) and where to restore it. The popup
 * sends the user to the setup page; the setup page restores one approval from the alert itself.
 */
export function missingAccessAlert(
  items: ReadonlyArray<MissingAccess>,
  surface: 'popup' | 'setup',
  t: Translate,
): { title: string; description: string; emphasis: string } | null {
  const [only, ...others] = items;
  if (!only) {
    return null;
  }
  if (others.length > 0) {
    const names = items.map((item) => item.name).join(', ');
    return {
      title: t('approvals.lostAccessManyTitle'),
      description: t(`approvals.lostAccessMany_${surface}`, { names }),
      emphasis: names,
    };
  }
  return {
    title: t(`approvals.lostAccessTitle_${only.kind}`),
    description: t(`approvals.lost_${only.kind}_${surface}`, { name: only.name }),
    emphasis: only.name,
  };
}
