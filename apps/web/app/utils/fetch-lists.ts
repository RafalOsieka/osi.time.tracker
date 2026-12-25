import type { ProjectDto } from '../../shared/types/project';
import type { TrackerDto } from '../../shared/types/tracker';

export function fetchProjects(): Promise<Array<ProjectDto>> {
  return $fetch<Array<ProjectDto>>('/api/projects');
}

export function fetchTrackers(): Promise<Array<TrackerDto>> {
  return $fetch<Array<TrackerDto>>('/api/trackers');
}
