import type { CreateProjectDto } from '../../shared/types/project';

/** Where a Project's time goes: its Tracker (null for a Local project) and Remote project scope. */
export interface ProjectBinding {
  trackerId: string | null;
  remoteProjectId: string | null;
  remoteProjectTitle: string | null;
}

/** The binding fields of a create or edit request: a left-out field keeps its value, null clears it. */
export type ProjectBindingRequest = Pick<
  CreateProjectDto,
  'trackerId' | 'remoteProjectId' | 'remoteProjectTitle'
>;

export type ProjectBindingDecision =
  | {
      ok: true;
      binding: ProjectBinding;
      /**
       * The Tracker the Project moves to, which the caller must check is the user's own and
       * not deleted; null when it keeps its Tracker or becomes local. A kept Tracker is never
       * checked again, so a Project whose Tracker was deleted can still be renamed.
       */
      newTrackerId: string | null;
    }
  | { ok: false; messageKey: 'error.projectRemoteScopeRequiresTracker' };

/**
 * Decides a Project's next Tracker and Remote project scope from its current binding
 * (`null` for a Project being created) and the request, shared by Project create and edit.
 *
 * A Remote project id means something only in its Tracker, so changing the Tracker clears
 * the scope, whatever the request says. The Project's Tasks keep their Remote issue links
 * as history; this decision never touches them.
 */
export function resolveProjectBinding(
  current: ProjectBinding | null,
  request: ProjectBindingRequest,
): ProjectBindingDecision {
  const currentTrackerId = current?.trackerId ?? null;
  const trackerId =
    request.trackerId === undefined ? currentTrackerId : (request.trackerId ?? null);
  const trackerChanged = current !== null && trackerId !== currentTrackerId;

  // The schema keeps the pair together, so the scope is left out only when both fields are.
  const scopeLeftOut =
    request.remoteProjectId === undefined && request.remoteProjectTitle === undefined;
  const requestedScope = scopeLeftOut
    ? {
        remoteProjectId: current?.remoteProjectId ?? null,
        remoteProjectTitle: current?.remoteProjectTitle ?? null,
      }
    : {
        remoteProjectId: request.remoteProjectId ?? null,
        remoteProjectTitle: request.remoteProjectTitle ?? null,
      };

  if (trackerChanged) {
    return {
      ok: true,
      binding: { trackerId, remoteProjectId: null, remoteProjectTitle: null },
      newTrackerId: trackerId,
    };
  }

  if (trackerId === null && requestedScope.remoteProjectId !== null) {
    return { ok: false, messageKey: 'error.projectRemoteScopeRequiresTracker' };
  }

  return {
    ok: true,
    binding: { trackerId, ...requestedScope },
    newTrackerId: current === null ? trackerId : null,
  };
}
