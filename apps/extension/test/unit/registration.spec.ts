import { describe, expect, it } from 'vite-plus/test';
import {
  contentScriptId,
  reconcileWebsiteContentScripts,
  registerWebsiteContentScript,
} from '../../src/content/registration.js';

/** Mirrors Chrome: registering an id twice throws. */
function fakeScripting() {
  const scripts = new Map<string, { id: string; matches: Array<string> }>();
  const scripting: ChromeScripting = {
    getRegisteredContentScripts: async () => [...scripts.values()],
    registerContentScripts: async (entries) => {
      for (const entry of entries) {
        if (scripts.has(entry.id)) {
          throw new Error('Duplicate script ID');
        }
        scripts.set(entry.id, { id: entry.id, matches: entry.matches });
      }
    },
    unregisterContentScripts: async ({ ids }) => {
      for (const id of ids) {
        scripts.delete(id);
      }
    },
  };
  return { scripts, scripting };
}

describe('content script registration', () => {
  it('registers the isolated content script for an approved origin', async () => {
    const origin = 'http://localhost:3000';
    const { scripts, scripting } = fakeScripting();
    await registerWebsiteContentScript(origin, scripting);
    expect(scripts.get(contentScriptId(origin))).toMatchObject({ matches: [`${origin}/*`] });
    await reconcileWebsiteContentScripts([], scripting);
    expect(scripts.size).toBe(0);
  });

  it('serializes settings and background reconciliation to avoid duplicate registrations', async () => {
    const { scripts, scripting } = fakeScripting();
    const origins = ['https://osi.example.com'];
    await Promise.all([
      reconcileWebsiteContentScripts(origins, scripting),
      reconcileWebsiteContentScripts(origins, scripting),
    ]);
    expect([...scripts.keys()]).toEqual([contentScriptId(origins[0])]);
  });
});
