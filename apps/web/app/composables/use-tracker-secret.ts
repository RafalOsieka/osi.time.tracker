import { z } from 'zod';

const STORAGE_KEY_PREFIX = 'rsc:';

type SecretStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Manages the browser-held API secret for a tracker.
 *
 * The secret is persisted only in `localStorage`, keyed by tracker id, and is
 * never sent to the server: it is used exclusively by the client when
 * performing the on-demand push of a time entry to the remote system.
 * The `rsc:` prefix is retained for backward compatibility with secrets stored
 * before the Clients → Trackers rename.
 *
 * Plaintext `localStorage` is accepted: same-origin JavaScript can always use
 * the token (client-side encryption would not change that), CSP is the XSS
 * control, and secrets are never stored server-side by design.
 *
 * `storage` replaces `localStorage` in unit tests. Without it, the server
 * reads and stores nothing.
 */
export function useTrackerSecret(storage?: SecretStorage) {
  function browserStorage(): SecretStorage | undefined {
    return storage ?? (import.meta.client ? window.localStorage : undefined);
  }

  function key(trackerId: string) {
    return `${STORAGE_KEY_PREFIX}${trackerId}`;
  }

  function get(trackerId: string): string | null {
    const parsed = z
      .string()
      .nullable()
      .safeParse(browserStorage()?.getItem(key(trackerId)) ?? null);
    return parsed.success ? parsed.data : null;
  }

  function set(trackerId: string, secret: string) {
    browserStorage()?.setItem(key(trackerId), secret);
  }

  function clear(trackerId: string) {
    browserStorage()?.removeItem(key(trackerId));
  }

  return { get, set, clear };
}
