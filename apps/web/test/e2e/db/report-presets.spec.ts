import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUsers } from '../helpers/seed';
import { UNKNOWN_ID } from '../helpers/fixtures';
import { createDatabaseClient } from '../../../server/db/client';
import { reportPresets, trackers } from '../../../server/db/schema';
import type { ReportPresetInput } from '../../../shared/types/report-preset';
import { listReportPresets, saveReportPreset } from '../../../server/utils/report-presets';

const describeReportPresets = requireDocker();

function rejection(status: number, messageKey: string) {
  return { status, data: { messageKey } };
}

describeReportPresets('Report preset queries', async () => {
  const dbUrl = await provisionDatabase();
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  async function seedUser() {
    const [user] = await seedUsers(dbUrl, [{ email: `${randomUUID()}@example.com` }]);
    return user!.id;
  }

  async function seedTracker(userId: string, name: string) {
    const [tracker] = await db
      .insert(trackers)
      .values({
        userId,
        name,
        systemType: 'openproject',
        baseUrl: 'https://op.example.com',
        directBrowserAccess: true,
        roundingRule: 'none',
      })
      .returning();
    return tracker!;
  }

  async function deleteTracker(id: string) {
    await db.update(trackers).set({ deletedAt: new Date() }).where(eq(trackers.id, id));
  }

  function input(trackerIds: string[], overrides: Partial<ReportPresetInput> = {}) {
    return {
      clientName: 'Helios Energy',
      trackerIds,
      hoursFormat: 'decimal',
      locale: 'pl',
      contractorDetails: null,
      ...overrides,
    } satisfies ReportPresetInput;
  }

  /** A preset stored as if last used at `lastUsedAt` (never when null) and created at `createdAt`. */
  async function presetUsedAt(
    userId: string,
    trackerId: string,
    clientName: string,
    lastUsedAt: string | null,
    createdAt: string,
  ) {
    const preset = await saveReportPreset(db, userId, input([trackerId], { clientName }), null);
    await db
      .update(reportPresets)
      .set({ lastUsedAt: lastUsedAt ? new Date(lastUsedAt) : null, createdAt: new Date(createdAt) })
      .where(eq(reportPresets.id, preset.id));
    return preset.id;
  }

  it('saves a new preset with its Trackers in order, marked as used now', async () => {
    const userId = await seedUser();
    const op = await seedTracker(userId, 'OP');
    const redmine = await seedTracker(userId, 'Redmine');

    const before = Date.now();
    const saved = await saveReportPreset(
      db,
      userId,
      input([redmine.id, op.id], { contractorDetails: 'NIP: 123-456-78-90\nul. Długa 1' }),
      null,
    );

    expect(saved).toMatchObject({
      clientName: 'Helios Energy',
      trackers: [
        { id: redmine.id, name: 'Redmine' },
        { id: op.id, name: 'OP' },
      ],
      inactiveTrackerCount: 0,
      hoursFormat: 'decimal',
      locale: 'pl',
      contractorDetails: 'NIP: 123-456-78-90\nul. Długa 1',
    });
    expect(Date.parse(saved.lastUsedAt!)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(saved.lastUsedAt!)).toBeLessThanOrEqual(Date.now());
    expect(await listReportPresets(db, userId)).toEqual([saved]);
  });

  it('replaces every field of a preset and marks it as used now', async () => {
    const userId = await seedUser();
    const op = await seedTracker(userId, 'OP');
    const third = await seedTracker(userId, 'Third');
    const id = await presetUsedAt(
      userId,
      op.id,
      'Helios',
      '2026-01-05T10:00:00.000Z',
      '2026-01-01',
    );
    await db
      .update(reportPresets)
      .set({ contractorDetails: 'NIP: 1' })
      .where(eq(reportPresets.id, id));

    const before = Date.now();
    const saved = await saveReportPreset(
      db,
      userId,
      input([third.id, op.id], { clientName: 'Nordwind', hoursFormat: 'hm', locale: 'en' }),
      id,
    );

    expect(saved).toMatchObject({
      id,
      clientName: 'Nordwind',
      trackers: [
        { id: third.id, name: 'Third' },
        { id: op.id, name: 'OP' },
      ],
      hoursFormat: 'hm',
      locale: 'en',
      contractorDetails: null,
    });
    expect(Date.parse(saved.lastUsedAt!)).toBeGreaterThanOrEqual(before);
    expect(await listReportPresets(db, userId)).toEqual([saved]);
  });

  it('lists the most recently used first, then never-used ones newest first', async () => {
    const userId = await seedUser();
    const { id: trackerId } = await seedTracker(userId, 'OP');
    const neverOld = await presetUsedAt(userId, trackerId, 'Never old', null, '2026-01-01');
    const usedEarlier = await presetUsedAt(
      userId,
      trackerId,
      'Used earlier',
      '2026-03-01T09:00:00.000Z',
      '2026-02-01',
    );
    const neverNew = await presetUsedAt(userId, trackerId, 'Never new', null, '2026-01-02');
    const usedLater = await presetUsedAt(
      userId,
      trackerId,
      'Used later',
      '2026-03-01T09:00:01.000Z',
      '2026-01-01',
    );

    const listed = await listReportPresets(db, userId);

    expect(listed.map((preset) => preset.id)).toEqual([usedLater, usedEarlier, neverNew, neverOld]);
    expect(listed.find((preset) => preset.id === neverNew)?.lastUsedAt).toBeNull();
  });

  it('lists soft-deleted Trackers only as a count', async () => {
    const userId = await seedUser();
    const op = await seedTracker(userId, 'OP');
    const redmine = await seedTracker(userId, 'Redmine');
    const third = await seedTracker(userId, 'Third');
    const saved = await saveReportPreset(db, userId, input([redmine.id, op.id, third.id]), null);

    await deleteTracker(redmine.id);
    await deleteTracker(third.id);

    expect(await listReportPresets(db, userId)).toEqual([
      expect.objectContaining({
        id: saved.id,
        trackers: [{ id: op.id, name: 'OP' }],
        inactiveTrackerCount: 2,
      }),
    ]);
  });

  it("refuses a Tracker that is not the user's active one, saving nothing", async () => {
    const userId = await seedUser();
    const own = await seedTracker(userId, 'OP');
    const removed = await seedTracker(userId, 'Removed');
    await deleteTracker(removed.id);
    const foreign = await seedTracker(await seedUser(), 'Foreign');
    const existing = await saveReportPreset(db, userId, input([own.id]), null);

    for (const trackerId of [foreign.id, UNKNOWN_ID, removed.id]) {
      const trackerIds = [own.id, trackerId];
      await expect(
        saveReportPreset(db, userId, input(trackerIds, { clientName: 'New' }), null),
      ).rejects.toMatchObject(rejection(422, 'error.reportPresetTrackerInvalid'));
      await expect(
        saveReportPreset(db, userId, input(trackerIds, { clientName: 'Renamed' }), existing.id),
      ).rejects.toMatchObject(rejection(422, 'error.reportPresetTrackerInvalid'));
    }

    expect(await listReportPresets(db, userId)).toEqual([existing]);
  });

  it("refuses a client name another of the user's presets has in any case", async () => {
    const userId = await seedUser();
    const { id: trackerId } = await seedTracker(userId, 'OP');
    const helios = await saveReportPreset(
      db,
      userId,
      input([trackerId], { clientName: 'helios energy' }),
      null,
    );
    const nordwind = await saveReportPreset(
      db,
      userId,
      input([trackerId], { clientName: 'Nordwind' }),
      null,
    );

    await expect(saveReportPreset(db, userId, input([trackerId]), null)).rejects.toMatchObject(
      rejection(409, 'error.reportPresetClientNameDuplicate'),
    );
    await expect(
      saveReportPreset(db, userId, input([trackerId]), nordwind.id),
    ).rejects.toMatchObject(rejection(409, 'error.reportPresetClientNameDuplicate'));

    expect(await listReportPresets(db, userId)).toEqual([nordwind, helios]);
    // Renaming a preset to its own name in another case is no duplicate.
    const renamed = await saveReportPreset(
      db,
      userId,
      input([trackerId], { clientName: 'HELIOS ENERGY' }),
      helios.id,
    );
    expect(renamed.clientName).toBe('HELIOS ENERGY');
  });

  it("lets another user's preset have the same client name", async () => {
    const alice = await seedUser();
    const bob = await seedUser();
    await saveReportPreset(db, alice, input([(await seedTracker(alice, 'OP')).id]), null);

    const saved = await saveReportPreset(
      db,
      bob,
      input([(await seedTracker(bob, 'OP')).id], { clientName: 'HELIOS ENERGY' }),
      null,
    );

    expect(saved.clientName).toBe('HELIOS ENERGY');
  });

  it("lists and saves only the user's own presets", async () => {
    const alice = await seedUser();
    const bob = await seedUser();
    const aliceTracker = await seedTracker(alice, 'OP');
    const bobTracker = await seedTracker(bob, 'OP');
    const alicePreset = await saveReportPreset(db, alice, input([aliceTracker.id]), null);
    const bobPreset = await saveReportPreset(
      db,
      bob,
      input([bobTracker.id], { clientName: 'Bob' }),
      null,
    );

    expect(await listReportPresets(db, alice)).toEqual([alicePreset]);
    expect(await listReportPresets(db, alice, bobPreset.id)).toEqual([]);
    for (const id of [bobPreset.id, UNKNOWN_ID]) {
      await expect(
        saveReportPreset(db, alice, input([aliceTracker.id], { clientName: 'Taken' }), id),
      ).rejects.toMatchObject(rejection(404, 'error.notFound'));
    }
    expect(await listReportPresets(db, bob)).toEqual([bobPreset]);
  });
});
