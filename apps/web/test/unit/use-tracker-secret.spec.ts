import { describe, expect, it } from 'vitest';
import { useTrackerSecret } from '../../app/composables/use-tracker-secret';

/** An in-memory stand-in for the browser's `localStorage`. */
function memoryStorage(entries: Record<string, string> = {}) {
  const store = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}

describe('useTrackerSecret', () => {
  it('keeps one API key per Tracker and reads it back in a later session', () => {
    const storage = memoryStorage();
    useTrackerSecret(storage).set('tracker-a', 'key-a');
    useTrackerSecret(storage).set('tracker-b', 'key-b');

    const later = useTrackerSecret(storage);
    expect(later.get('tracker-a')).toBe('key-a');
    expect(later.get('tracker-b')).toBe('key-b');
  });

  it('reads an API key saved before the Clients to Trackers rename', () => {
    const { get } = useTrackerSecret(memoryStorage({ 'rsc:tracker-a': 'old-key' }));

    expect(get('tracker-a')).toBe('old-key');
  });

  it('returns null for a Tracker without a stored API key', () => {
    const { get } = useTrackerSecret(memoryStorage());

    expect(get('unknown')).toBeNull();
  });

  it('forgets the API key of one Tracker on clear', () => {
    const storage = memoryStorage();
    const { get, set, clear } = useTrackerSecret(storage);
    set('tracker-a', 'key-a');
    set('tracker-b', 'key-b');

    clear('tracker-a');

    expect(get('tracker-a')).toBeNull();
    expect(get('tracker-b')).toBe('key-b');
  });

  it('reads and stores nothing on the server', () => {
    const { get, set } = useTrackerSecret();

    set('tracker-a', 'key-a');

    expect(get('tracker-a')).toBeNull();
  });
});
