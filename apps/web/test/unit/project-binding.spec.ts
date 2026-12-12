import { describe, expect, it } from 'vitest';
import { resolveProjectBinding } from '../../server/utils/project-binding';

const trackerA = '018f2f8a-0000-7abc-8def-00000000000a';
const trackerB = '018f2f8a-0000-7abc-8def-00000000000b';

describe('resolveProjectBinding for a new Project', () => {
  it('binds to the requested Tracker and Remote project scope', () => {
    expect(
      resolveProjectBinding(null, {
        trackerId: trackerA,
        remoteProjectId: '3',
        remoteProjectTitle: 'Spike Root',
      }),
    ).toEqual({
      ok: true,
      binding: { trackerId: trackerA, remoteProjectId: '3', remoteProjectTitle: 'Spike Root' },
      newTrackerId: trackerA,
    });
  });

  it('is a Local project with no scope when the Tracker and scope are left out', () => {
    expect(resolveProjectBinding(null, {})).toEqual({
      ok: true,
      binding: { trackerId: null, remoteProjectId: null, remoteProjectTitle: null },
      newTrackerId: null,
    });
  });

  it.each([{ trackerId: null }, {}])('refuses a scope on a Local project (%o)', (tracker) => {
    expect(
      resolveProjectBinding(null, {
        ...tracker,
        remoteProjectId: '3',
        remoteProjectTitle: 'Spike Root',
      }),
    ).toEqual({ ok: false, messageKey: 'error.projectRemoteScopeRequiresTracker' });
  });
});

describe('resolveProjectBinding for an existing Project', () => {
  const scoped = { trackerId: trackerA, remoteProjectId: '3', remoteProjectTitle: 'Spike Root' };
  const local = { trackerId: null, remoteProjectId: null, remoteProjectTitle: null };

  it('keeps the Tracker and the scope when both are left out', () => {
    expect(resolveProjectBinding(scoped, {})).toEqual({
      ok: true,
      binding: scoped,
      newTrackerId: null,
    });
  });

  it('clears the scope sent as null and keeps the Tracker', () => {
    expect(
      resolveProjectBinding(scoped, { remoteProjectId: null, remoteProjectTitle: null }),
    ).toEqual({
      ok: true,
      binding: { trackerId: trackerA, remoteProjectId: null, remoteProjectTitle: null },
      newTrackerId: null,
    });
  });

  it('replaces the scope under the same Tracker without checking that Tracker again', () => {
    expect(
      resolveProjectBinding(scoped, {
        trackerId: trackerA,
        remoteProjectId: '4',
        remoteProjectTitle: 'Spike Child',
      }),
    ).toEqual({
      ok: true,
      binding: { trackerId: trackerA, remoteProjectId: '4', remoteProjectTitle: 'Spike Child' },
      newTrackerId: null,
    });
  });

  it.each([
    { label: 'left out', scope: {} },
    { label: 'echoed', scope: { remoteProjectId: '3', remoteProjectTitle: 'Spike Root' } },
  ])('clears the scope when the Tracker changes and the scope is $label', ({ scope }) => {
    expect(resolveProjectBinding(scoped, { trackerId: trackerB, ...scope })).toEqual({
      ok: true,
      binding: { trackerId: trackerB, remoteProjectId: null, remoteProjectTitle: null },
      newTrackerId: trackerB,
    });
  });

  it('clears the scope when the Project is detached, even if the request echoes it', () => {
    expect(
      resolveProjectBinding(scoped, {
        trackerId: null,
        remoteProjectId: '3',
        remoteProjectTitle: 'Spike Root',
      }),
    ).toEqual({ ok: true, binding: local, newTrackerId: null });
  });

  it('binds a Local project to a Tracker it must check', () => {
    expect(resolveProjectBinding(local, { trackerId: trackerA })).toEqual({
      ok: true,
      binding: { trackerId: trackerA, remoteProjectId: null, remoteProjectTitle: null },
      newTrackerId: trackerA,
    });
  });

  it.each([{ trackerId: null }, {}])(
    'refuses a scope on a Project that stays local (%o)',
    (tracker) => {
      expect(
        resolveProjectBinding(local, {
          ...tracker,
          remoteProjectId: '3',
          remoteProjectTitle: 'Spike Root',
        }),
      ).toEqual({ ok: false, messageKey: 'error.projectRemoteScopeRequiresTracker' });
    },
  );
});
