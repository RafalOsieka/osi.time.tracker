import { describe, expect, it } from 'vite-plus/test';
import { resolveActivityScope } from '@osi/time-tracker-remote-trackers/contracts';

describe('resolveActivityScope', () => {
  it('gives OpenProject issues a distinct scope per work package', () => {
    expect(resolveActivityScope('openproject', '1')).not.toBe(
      resolveActivityScope('openproject', '2'),
    );
  });

  it('gives every Redmine issue the same tracker-wide scope', () => {
    expect(resolveActivityScope('redmine', '1')).toBe(resolveActivityScope('redmine', '2'));
  });
});
