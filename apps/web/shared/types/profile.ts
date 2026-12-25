import { z } from 'zod';

/** Display name limit after trimming. */
export const DISPLAY_NAME_MAX_LENGTH = 100;

/**
 * Selectable timezones: `UTC` (the default for new and migrated users) followed by
 * Intl's canonical IANA zones, which do not list `UTC` themselves.
 */
export const TIME_ZONES: ReadonlyArray<string> = ['UTC', ...Intl.supportedValuesOf('timeZone')];

const supportedTimeZones = new Set(TIME_ZONES);

export const displayNameSchema = z
  .string({ error: 'error.profileDisplayNameRequired' })
  .trim()
  .min(1, { error: 'error.profileDisplayNameRequired' })
  .max(DISPLAY_NAME_MAX_LENGTH, { error: 'error.profileDisplayNameTooLong' });

export const timezoneSchema = z
  .string({ error: 'error.profileInvalidTimezone' })
  .refine((value) => supportedTimeZones.has(value), { error: 'error.profileInvalidTimezone' });

/** Partial `PATCH /api/user/profile` body; unknown keys such as `weekStart` are stripped. */
export const profileSchema = z
  .object({ displayName: displayNameSchema, timezone: timezoneSchema })
  .partial();

export type UpdateProfileDto = z.infer<typeof profileSchema>;

/** The user's profile as returned by the profile API and carried in the session. */
export type ProfileDto = Required<UpdateProfileDto>;
