interface ChromeRuntimeSender {
  id?: string;
  origin?: string;
  url?: string;
  frameId?: number;
  tab?: { id?: number };
  documentId?: string;
}

type ChromeJson =
  | string
  | number
  | boolean
  | null
  | Array<ChromeJson>
  | { readonly [key: string]: ChromeJson };

interface ChromeRuntimePort {
  name: string;
  sender?: ChromeRuntimeSender;
  postMessage(message: ChromeJson): void;
  disconnect(): void;
  onMessage: { addListener(callback: (message: ChromeJson) => void): void };
  onDisconnect: { addListener(callback: () => void): void };
}

interface ChromeStorageArea {
  get(keys: string): Promise<{ readonly [key: string]: ChromeJson | undefined }>;
  set(items: { readonly [key: string]: ChromeJson }): Promise<void>;
}

interface ChromeStorageChanges {
  addListener(
    callback: (
      changes: { readonly [key: string]: { newValue?: ChromeJson } },
      area: string,
    ) => void,
  ): void;
  removeListener(
    callback: (
      changes: { readonly [key: string]: { newValue?: ChromeJson } },
      area: string,
    ) => void,
  ): void;
}

interface ChromePermissionChanges {
  addListener(
    callback: (permissions: { origins?: Array<string>; permissions?: Array<string> }) => void,
  ): void;
  removeListener(
    callback: (permissions: { origins?: Array<string>; permissions?: Array<string> }) => void,
  ): void;
}

interface ChromePermissions {
  onAdded: ChromePermissionChanges;
  onRemoved: ChromePermissionChanges;
  contains(permissions: { origins: Array<string> }): Promise<boolean>;
  request(permissions: { origins: Array<string> }): Promise<boolean>;
  remove(permissions: { origins: Array<string> }): Promise<boolean>;
  getAll(): Promise<{ origins?: Array<string> }>;
}

interface ChromeRegisteredContentScript {
  id: string;
}

interface ChromeScripting {
  registerContentScripts(
    scripts: Array<{
      id: string;
      matches: Array<string>;
      js: Array<string>;
      runAt: 'document_start';
      world: 'ISOLATED';
      persistAcrossSessions: boolean;
    }>,
  ): Promise<void>;
  unregisterContentScripts(filter: { ids: Array<string> }): Promise<void>;
  getRegisteredContentScripts(): Promise<Array<ChromeRegisteredContentScript>>;
}

interface ChromeTab {
  id?: number;
  windowId: number;
  url?: string;
}

interface ChromeTabs {
  query(queryInfo: {
    url?: string;
    active?: boolean;
    currentWindow?: boolean;
  }): Promise<Array<ChromeTab>>;
  update(tabId: number, properties: { active: boolean }): Promise<ChromeTab | undefined>;
  create(properties: { url: string }): Promise<ChromeTab>;
}

interface ChromeWindows {
  update(windowId: number, properties: { focused: boolean }): Promise<{ id?: number }>;
}

declare const chrome: {
  runtime: {
    id: string;
    connect(connectInfo: { name: string }): ChromeRuntimePort;
    openOptionsPage(): void;
    getManifest(): { version: string };
    getURL(path: string): string;
    onConnect: { addListener(callback: (port: ChromeRuntimePort) => void): void };
    onStartup: { addListener(callback: () => void): void };
    onInstalled: { addListener(callback: () => void): void };
  };
  storage: {
    local: ChromeStorageArea;
    session: ChromeStorageArea;
    onChanged: ChromeStorageChanges;
  };
  permissions: ChromePermissions;
  scripting: ChromeScripting;
  tabs: ChromeTabs;
  action: {
    setBadgeText(details: { text: string }): Promise<void>;
    getBadgeText(details: { tabId?: number }): Promise<string>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
    setTitle(details: { title: string }): Promise<void>;
  };
  windows: ChromeWindows;
};
