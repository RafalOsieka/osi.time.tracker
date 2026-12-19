// PROTOTYPE (wayfinder #253): throwaway state for the Agent access variants on /profile.
// Lives only on the `prototype/agent-access-profile` branch. State is in memory (useState), so a
// reload starts from "all off", as a new browser would.

export type AgentToolKind = 'read' | 'write';
export type AgentToolArea = 'timer' | 'entries' | 'lookup';

export interface PrototypeAgentTool {
  id: string;
  kind: AgentToolKind;
  area: AgentToolArea;
  label: string;
  description: string;
}

/** The first tool set from "Which UI operations become the first Agent tools" (#252). */
export const PROTOTYPE_AGENT_TOOLS: readonly PrototypeAgentTool[] = [
  {
    id: 'get_running_time_entry',
    kind: 'read',
    area: 'timer',
    label: 'See the running time entry',
    description: 'What the timer is tracking now.',
  },
  {
    id: 'list_time_entries',
    kind: 'read',
    area: 'entries',
    label: 'List a day’s time entries',
    description: 'Every time entry started on one day.',
  },
  {
    id: 'list_projects',
    kind: 'read',
    area: 'lookup',
    label: 'List projects',
    description: 'Your projects and the tracker each one exports to.',
  },
  {
    id: 'search_tasks',
    kind: 'read',
    area: 'lookup',
    label: 'Search tasks',
    description: 'Tasks by title or project, most recently used first.',
  },
  {
    id: 'search_remote_issues',
    kind: 'read',
    area: 'lookup',
    label: 'Search remote issues',
    description: 'Issues in a project’s tracker, with the API key saved in this browser.',
  },
  {
    id: 'start_time_entry',
    kind: 'write',
    area: 'timer',
    label: 'Start the timer',
    description: 'Starts a time entry and stops the running one.',
  },
  {
    id: 'stop_time_entry',
    kind: 'write',
    area: 'timer',
    label: 'Stop the timer',
    description: 'Stops the running time entry.',
  },
  {
    id: 'add_time_entry',
    kind: 'write',
    area: 'entries',
    label: 'Add a time entry',
    description: 'Adds a finished time entry with its start and stop.',
  },
  {
    id: 'correct_time_entry',
    kind: 'write',
    area: 'entries',
    label: 'Correct a time entry',
    description: 'Changes the times, title, project or task of an entry. Never deletes one.',
  },
  {
    id: 'link_remote_issue',
    kind: 'write',
    area: 'entries',
    label: 'Link a task’s day to an issue',
    description: 'Moves one day of a task’s time entries to a remote issue, or unlinks them.',
  },
];

/**
 * The prototype's Agent access: which tools are on, whether this browser offers WebMCP
 * (`?webmcp=on|off` overrides the real detection) and the browser's name for "this browser" copy.
 */
export function usePrototypeAgentAccess() {
  const enabled = useState<Record<string, boolean>>('prototype-agent-access', () => ({}));
  const route = useRoute();
  const detected = useState<boolean | null>('prototype-webmcp-detected', () => null);
  const browserName = useState<string>('prototype-browser-name', () => '');

  onMounted(() => {
    detected.value = 'modelContext' in document || 'toolManager' in window;
    browserName.value = describeBrowser();
  });

  const webmcpAvailable = computed(() => {
    if (route.query.webmcp === 'on') return true;
    if (route.query.webmcp === 'off') return false;
    return detected.value ?? false;
  });

  const enabledIds = computed(() =>
    PROTOTYPE_AGENT_TOOLS.filter((tool) => enabled.value[tool.id]).map((tool) => tool.id),
  );
  /** What agents would see: a tool is registered only while it is on and WebMCP exists. */
  const registeredIds = computed(() => (webmcpAvailable.value ? enabledIds.value : []));

  function setTool(id: string, on: boolean) {
    enabled.value = { ...enabled.value, [id]: on };
  }

  function setMany(ids: readonly string[]) {
    enabled.value = Object.fromEntries(PROTOTYPE_AGENT_TOOLS.map((tool) => [tool.id, ids.includes(tool.id)]));
  }

  return { enabled, enabledIds, registeredIds, webmcpAvailable, browserName, setTool, setMany };
}

function describeBrowser(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'this browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Linux/.test(ua)
          ? 'Linux'
          : '';
  return os ? `${browser} on ${os}` : browser;
}
