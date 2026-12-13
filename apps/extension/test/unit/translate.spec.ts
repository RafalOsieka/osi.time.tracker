import { describe, expect, it } from 'vite-plus/test';
import { translate } from '../../src/i18n/translate.js';

describe('translate', () => {
  it('fills every placeholder of a message from its params', () => {
    expect(
      translate('pl', 'approvals.revokeWebsiteConfirmBody', {
        website: 'https://time.example.com',
        count: 3,
      }),
    ).toBe(
      'Rozszerzenie przestanie działać dla https://time.example.com i\u00a0usunie zatwierdzenia jej 3 trackerów:',
    );
  });

  it('keeps a placeholder that has no param', () => {
    expect(translate('en', 'approvals.revokeWebsiteConfirmBody', { count: 2 })).toBe(
      'The extension will stop acting for {website} and remove the approval of its 2 trackers:',
    );
  });

  it.each(['approvals.noSuchMessage', 'nosuchgroup.name', 'approvals', 'app.name.extra'])(
    'returns the key %s itself when no catalog has it',
    (key) => {
      expect(translate('pl', key, { count: 1 })).toBe(key);
    },
  );
});
