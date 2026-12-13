import { z } from 'zod';
import type { TrackerSystemType } from '@osi/time-tracker-remote-trackers/contracts';

export const PROJECT_NAME_MAX_LENGTH = 100;
export const PROJECT_REMOTE_PROJECT_ID_MAX_LENGTH = 64;
export const PROJECT_REMOTE_PROJECT_TITLE_MAX_LENGTH = 200;

export const createProjectSchema = z
  .object({
    name: z
      .string({ error: 'error.projectNameRequired' })
      .trim()
      .min(1, { error: 'error.projectNameRequired' })
      .max(PROJECT_NAME_MAX_LENGTH, { error: 'error.projectNameTooLong' }),
    trackerId: z.uuid({ error: 'error.projectTrackerInvalid' }).nullish(),
    // Optional remote-project scope: a single remote project id +
    // cached title, restricting remote-issue search to that project and its
    // descendants. Both fields SHALL be present together, and only when
    // `trackerId` is set.
    remoteProjectId: z
      .string({ error: 'error.projectRemoteScopeIncomplete' })
      .trim()
      .min(1, { error: 'error.projectRemoteScopeIncomplete' })
      .max(PROJECT_REMOTE_PROJECT_ID_MAX_LENGTH, { error: 'error.projectRemoteScopeIncomplete' })
      .nullish(),
    remoteProjectTitle: z
      .string({ error: 'error.projectRemoteScopeIncomplete' })
      .trim()
      .min(1, { error: 'error.projectRemoteScopeIncomplete' })
      .max(PROJECT_REMOTE_PROJECT_TITLE_MAX_LENGTH, {
        error: 'error.projectRemoteScopeIncomplete',
      })
      .nullish(),
  })
  .refine((value) => Boolean(value.remoteProjectId) === Boolean(value.remoteProjectTitle), {
    error: 'error.projectRemoteScopeIncomplete',
    path: ['remoteProjectId'],
  });
// "Scope requires a tracker" and the edit rules (a left-out field keeps its value, a Tracker
// change clears the scope) live in the server's Project binding module, which knows the
// Project's current binding; this schema sees only the body.

export type CreateProjectDto = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = createProjectSchema;

export type UpdateProjectDto = z.infer<typeof updateProjectSchema>;

export const listProjectsQuerySchema = z.object({
  trackerId: z.string().optional(),
});

export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

export interface ProjectDto {
  id: string;
  name: string;
  trackerId: string | null;
  trackerName: string | null;
  // The Tracker's system, so lists can show its type mark; null for local projects.
  trackerSystemType: TrackerSystemType | null;
  remoteProjectId: string | null;
  remoteProjectTitle: string | null;
  // Seconds tracked in the last 30 days: ranks @project mentions and shows on the Projects list.
  recentTrackedSeconds: number;
  createdAt: string;
}
