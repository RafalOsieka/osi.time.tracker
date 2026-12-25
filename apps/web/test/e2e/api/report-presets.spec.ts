import { expect, it } from 'vitest';
import type { z } from 'zod';
import { url } from '../helpers/url';
import { seedAndLogin } from '../helpers/session';
import type { SeededSession } from '../helpers/session';
import { createTracker, jsonBody } from '../helpers/http';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';
import { UNKNOWN_ID } from '../helpers/fixtures';
import { REPORT_PRESET_CONTRACTOR_DETAILS_MAX_LENGTH } from '../../../shared/types/report-preset';
import type { ReportPresetDto, reportPresetInputSchema } from '../../../shared/types/report-preset';

const describeReportPresets = requireDocker();

type Session = Pick<SeededSession, 'jar' | 'token'>;
/** The request body as sent, where optional fields such as `contractorDetails` may be omitted. */
type PresetBody = z.input<typeof reportPresetInputSchema>;

function presetBody(trackerIds: Array<string>, overrides: Partial<PresetBody> = {}): PresetBody {
  return {
    clientName: 'Helios Energy',
    trackerIds,
    hoursFormat: 'decimal',
    locale: 'pl',
    ...overrides,
  };
}

async function send(
  { jar, token }: Session,
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: PresetBody,
): Promise<Response> {
  return fetch(url(path), {
    method,
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function listPresets({ jar }: Session): Promise<Array<ReportPresetDto>> {
  const res = await fetch(url('/api/report-presets'), { headers: { cookie: jar.header() } });
  expect(res.status).toBe(200);
  return jsonBody(res);
}

async function createPreset(
  session: Session,
  trackerIds: Array<string>,
  overrides: Partial<PresetBody> = {},
): Promise<ReportPresetDto> {
  const res = await send(session, 'POST', '/api/report-presets', presetBody(trackerIds, overrides));
  expect(res.status).toBe(200);
  return jsonBody(res);
}

describeReportPresets('report presets API integration', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl });

  it('creates a preset and lists it', async () => {
    const session = await seedAndLogin(dbUrl);
    const op = await createTracker(session.jar, session.token, 'OP');

    const created = await createPreset(session, [op.id], { clientName: '  Helios Energy  ' });

    expect(created).toMatchObject({
      clientName: 'Helios Energy',
      trackers: [{ id: op.id, name: 'OP' }],
      hoursFormat: 'decimal',
      locale: 'pl',
    });
    expect(await listPresets(session)).toEqual([created]);
  });

  it('updates a preset', async () => {
    const session = await seedAndLogin(dbUrl);
    const op = await createTracker(session.jar, session.token, 'OP');
    const redmine = await createTracker(session.jar, session.token, 'Redmine');
    const preset = await createPreset(session, [op.id]);

    const res = await send(
      session,
      'PATCH',
      `/api/report-presets/${preset.id}`,
      presetBody([redmine.id], { clientName: 'Nordwind', locale: 'en', hoursFormat: 'hm' }),
    );
    expect(res.status).toBe(200);
    const updated: ReportPresetDto = await res.json();
    expect(updated).toMatchObject({
      id: preset.id,
      clientName: 'Nordwind',
      trackers: [{ id: redmine.id, name: 'Redmine' }],
      hoursFormat: 'hm',
      locale: 'en',
    });
    expect(await listPresets(session)).toEqual([updated]);
  });

  it('stores trimmed multiline contractor details and clears them on update without the field', async () => {
    const session = await seedAndLogin(dbUrl);
    const tracker = await createTracker(session.jar, session.token, 'OP');

    const created = await createPreset(session, [tracker.id], {
      contractorDetails: '  NIP: 123-456-78-90\nul. Długa 1\n\n',
    });
    expect(created.contractorDetails).toBe('NIP: 123-456-78-90\nul. Długa 1');
    expect(await listPresets(session)).toEqual([created]);

    const blank = await createPreset(session, [tracker.id], {
      clientName: 'Nordwind',
      contractorDetails: ' \n ',
    });
    expect(blank.contractorDetails).toBeNull();

    const cleared = await send(
      session,
      'PATCH',
      `/api/report-presets/${created.id}`,
      presetBody([tracker.id]),
    );
    expect(cleared.status).toBe(200);
    const [listed] = (await listPresets(session)).filter((preset) => preset.id === created.id);
    expect(listed?.contractorDetails).toBeNull();
  });

  it('rejects oversized contractor details with 422 and persists nothing', async () => {
    const session = await seedAndLogin(dbUrl);
    const tracker = await createTracker(session.jar, session.token, 'OP');

    const res = await send(
      session,
      'POST',
      '/api/report-presets',
      presetBody([tracker.id], {
        contractorDetails: 'a'.repeat(REPORT_PRESET_CONTRACTOR_DETAILS_MAX_LENGTH + 1),
      }),
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body?.data?.messageKey).toBe('error.reportPresetContractorDetailsTooLong');
    expect(body?.data?.params).toEqual({ max: REPORT_PRESET_CONTRACTOR_DETAILS_MAX_LENGTH });
    expect(await listPresets(session)).toEqual([]);
  });

  it('rejects an invalid or missing tracker with 422', async () => {
    const alice = await seedAndLogin(dbUrl);
    const own = await createTracker(alice.jar, alice.token, 'OP');

    const res = await send(alice, 'POST', '/api/report-presets', presetBody([own.id, UNKNOWN_ID]));
    expect(res.status).toBe(422);
    expect((await res.json())?.data?.messageKey).toBe('error.reportPresetTrackerInvalid');

    const invalid = await send(alice, 'POST', '/api/report-presets', presetBody([]));
    expect(invalid.status).toBe(422);
    expect((await invalid.json())?.data?.messageKey).toBe('error.reportPresetTrackersRequired');

    expect(await listPresets(alice)).toEqual([]);
  });

  it('rejects a duplicate client name with 409', async () => {
    const session = await seedAndLogin(dbUrl);
    const tracker = await createTracker(session.jar, session.token, 'OP');
    await createPreset(session, [tracker.id]);

    const created = await send(session, 'POST', '/api/report-presets', presetBody([tracker.id]));
    expect(created.status).toBe(409);
    expect((await created.json())?.data?.messageKey).toBe('error.reportPresetClientNameDuplicate');
  });

  it('returns 404 for foreign or unknown presets on update and delete', async () => {
    const alice = await seedAndLogin(dbUrl);
    const bob = await seedAndLogin(dbUrl);
    const aliceTracker = await createTracker(alice.jar, alice.token, 'OP');
    const bobTracker = await createTracker(bob.jar, bob.token, 'Bob OP');
    const alicePreset = await createPreset(alice, [aliceTracker.id]);

    for (const id of [alicePreset.id, UNKNOWN_ID]) {
      const patched = await send(
        bob,
        'PATCH',
        `/api/report-presets/${id}`,
        presetBody([bobTracker.id]),
      );
      expect(patched.status).toBe(404);
      const deleted = await send(bob, 'DELETE', `/api/report-presets/${id}`);
      expect(deleted.status).toBe(404);
    }

    expect(await listPresets(alice)).toEqual([alicePreset]);
  });

  it('delete removes the preset from the list', async () => {
    const session = await seedAndLogin(dbUrl);
    const tracker = await createTracker(session.jar, session.token, 'OP');
    const preset = await createPreset(session, [tracker.id]);

    const res = await send(session, 'DELETE', `/api/report-presets/${preset.id}`);
    expect(res.status).toBe(200);
    expect(await listPresets(session)).toEqual([]);
  });

  it('requires a session and a CSRF token', async () => {
    const session = await seedAndLogin(dbUrl);
    const tracker = await createTracker(session.jar, session.token, 'OP');

    const unauthenticated = await fetch(url('/api/report-presets'));
    expect(unauthenticated.status).toBe(401);

    const withoutCsrf = await fetch(url('/api/report-presets'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: session.jar.header() },
      body: JSON.stringify(presetBody([tracker.id])),
    });
    expect(withoutCsrf.ok).toBe(false);
    expect(await listPresets(session)).toEqual([]);
  });
});
