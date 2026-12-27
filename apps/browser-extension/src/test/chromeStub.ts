import { vi } from "vitest";
import type { Channel } from "../channel";

// A Chrome event: listeners can be added, removed and fired by the test.
export class StubEvent<T extends (...args: never[]) => void> {
  readonly listeners = new Set<T>();
  addListener = (listener: T) => void this.listeners.add(listener);
  removeListener = (listener: T) => void this.listeners.delete(listener);
  emit(...args: Parameters<T>): void {
    for (const listener of [...this.listeners]) listener(...args);
  }
}

export function tab(id: number, extra: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
  return {
    id,
    windowId: 1,
    groupId: -1,
    index: id,
    url: `https://example.invalid/${id}`,
    title: `Page ${id}`,
    active: false,
    pinned: false,
    highlighted: false,
    incognito: false,
    discarded: false,
    autoDiscardable: true,
    selected: false,
    frozen: false,
    ...extra
  } as chrome.tabs.Tab;
}

export function tabGroup(id: number): chrome.tabGroups.TabGroup {
  return { id, windowId: 1, color: "grey", title: "", collapsed: false, shared: false };
}

// The Chrome APIs that the extension classes call, backed by in-memory tabs.
export function createChromeStub() {
  const tabs = new Map<number, chrome.tabs.Tab>();
  let nextTabId = 100;
  let nextGroupId = 7;
  const groups = new Map<number, chrome.tabGroups.TabGroup>();
  const sessionStorage: Record<string, unknown> = {};
  const events = {
    tabCreated: new StubEvent<(tab: chrome.tabs.Tab) => void>(),
    tabRemoved: new StubEvent<(tabId: number, info: chrome.tabs.OnRemovedInfo) => void>(),
    tabUpdated: new StubEvent<
      (tabId: number, change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => void
    >(),
    debuggerEvent: new StubEvent<
      (source: chrome.debugger.DebuggerSession, method: string, params?: object) => void
    >(),
    debuggerDetach: new StubEvent<(source: chrome.debugger.Debuggee, reason: string) => void>(),
    groupRemoved: new StubEvent<(group: chrome.tabGroups.TabGroup) => void>(),
    message: new StubEvent<
      (message: object, sender: object, respond: (response: object) => void) => boolean
    >(),
    actionClick: new StubEvent<() => void>()
  };
  // Chrome reports a change of group as a tab update.
  const moveToGroup = (ids: number | number[], groupId: number) => {
    for (const id of [ids].flat()) {
      const moved = { ...(tabs.get(id) ?? tab(id)), groupId };
      tabs.set(id, moved);
      events.tabUpdated.emit(id, { groupId }, moved);
    }
  };
  const attached = new Set<number>();
  const commands: { tabId: number; method: string }[] = [];

  const stub = {
    tabs: {
      onCreated: events.tabCreated,
      onRemoved: events.tabRemoved,
      onUpdated: events.tabUpdated,
      get: vi.fn(async (id: number) => {
        const found = tabs.get(id);
        if (!found) throw new Error(`No tab with id: ${id}`);
        return found;
      }),
      query: vi.fn(async () => [...tabs.values()]),
      create: vi.fn(async ({ url }: { url?: string }) => {
        const created = tab(nextTabId++, { ...(url ? { url } : {}) });
        tabs.set(created.id!, created);
        return created;
      }),
      update: vi.fn(async (id: number, props: chrome.tabs.UpdateProperties) => {
        const updated = { ...(tabs.get(id) ?? tab(id)), ...props } as chrome.tabs.Tab;
        tabs.set(id, updated);
        return updated;
      }),
      remove: vi.fn(async (ids: number | number[]) => {
        for (const id of [ids].flat()) tabs.delete(id);
      }),
      group: vi.fn(async (options: chrome.tabs.GroupOptions) => {
        const groupId = options.groupId ?? nextGroupId++;
        if (!groups.has(groupId)) groups.set(groupId, tabGroup(groupId));
        moveToGroup(options.tabIds!, groupId);
        return groupId;
      }),
      ungroup: vi.fn(async (ids: number | number[]) => moveToGroup(ids, -1))
    },
    tabGroups: {
      onRemoved: events.groupRemoved,
      query: vi.fn(async () => [...groups.values()]),
      update: vi.fn(async (id: number, props: chrome.tabGroups.UpdateProperties) => {
        const updated = { ...(groups.get(id) ?? tabGroup(id)), ...props };
        groups.set(id, updated as chrome.tabGroups.TabGroup);
        return updated;
      })
    },
    debugger: {
      onEvent: events.debuggerEvent,
      onDetach: events.debuggerDetach,
      getTargets: vi.fn(async () => []),
      attach: vi.fn(async ({ tabId }: { tabId: number }) => void attached.add(tabId)),
      detach: vi.fn(async ({ tabId }: { tabId: number }) => void attached.delete(tabId)),
      sendCommand: vi.fn(async ({ tabId }: { tabId: number }, method: string) => {
        commands.push({ tabId, method });
        return { ok: true };
      })
    },
    action: {
      setBadgeText: vi.fn(async () => undefined),
      setBadgeBackgroundColor: vi.fn(async () => undefined),
      setTitle: vi.fn(async () => undefined),
      onClicked: events.actionClick
    },
    windows: { update: vi.fn(async () => undefined) },
    storage: {
      session: {
        get: vi.fn(async () => ({ ...sessionStorage })),
        set: vi.fn(async (values: object) => void Object.assign(sessionStorage, values)),
        remove: vi.fn(async (key: string) => void delete sessionStorage[key])
      }
    },
    runtime: {
      getPlatformInfo: vi.fn(async () => ({})),
      getURL: vi.fn((path: string) => `chrome-extension://invented/${path}`),
      onMessage: events.message
    },
    i18n: { getMessage: vi.fn((key: string) => key) }
  };

  return {
    stub,
    events,
    attached,
    commands,
    groups,
    sessionStorage,
    addGroup(id: number, extra: Partial<chrome.tabGroups.TabGroup> = {}) {
      groups.set(id, { ...tabGroup(id), ...extra });
    },
    moveToGroup,
    addTab(id: number, extra: Partial<chrome.tabs.Tab> = {}) {
      const added = tab(id, extra);
      tabs.set(id, added);
      return added;
    }
  };
}

// The Channel of a client, without a WebSocket: the test reads what the extension sent.
export function createFakeChannel() {
  const sent: { method: string; params: unknown }[] = [];
  const channel = {
    closed: false,
    onCommand: undefined as ((method: string, params: unknown[]) => Promise<unknown>) | undefined,
    onClose: undefined as (() => void) | undefined,
    sendEvent: vi.fn((method: string, params: unknown) => void sent.push({ method, params })),
    close: vi.fn(function (this: { closed: boolean; onClose?: () => void }) {
      if (this.closed) return;
      this.closed = true;
      this.onClose?.();
    })
  };
  return { channel: channel as unknown as Channel & typeof channel, sent };
}
