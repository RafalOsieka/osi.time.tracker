import { describe, expect, it } from 'vite-plus/test';

describe('package public exports', () => {
  it('rejects undeclared deep imports', async () => {
    const blocked = [
      '@osi/time-tracker-remote-trackers/internal/remote-id',
      '@osi/time-tracker-remote-trackers/src/contracts/json.js',
    ];
    for (const specifier of blocked) {
      await expect(import(/* @vite-ignore */ specifier)).rejects.toThrow(/is not exported/);
    }
  });
});
