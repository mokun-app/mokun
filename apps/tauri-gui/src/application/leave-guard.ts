/**
 * The shell's leave guard: a page with unsaved work (the Agents editor) registers a "dirty?" probe;
 * the shell asks it before a navigation moves the user to another tab or project, where the editor
 * cannot be kept. One owner for every way out (sidebar rows, tabs, project
 * switch, search palette, outside links) — the shell state setter is the one
 * choke point they all pass through (`app/use-guarded-shell.ts`).
 */

import type { AppShellState } from "./app-shell-store.js";

/**
 * What a dirty page loses: the Agents editor (kept across pages, not tabs or projects), the workspace
 * editor (kept per project, so no navigation loses it — only quitting does), a design edit, or what
 * saves by itself — an open whiteboard, a mail draft (written when its view goes; only quitting needs
 * to wait).
 */
export type LeaveScope = "agents" | "workspace-editor" | "design-edit" | "autosave";

/**
 * How long a quit waits for the pending writers (a design edit's drafts) before it goes on without them.
 * The write is a local request to the runtime: this is its slow tail, not a round trip.
 * @provenance cap
 */
export const QUIT_FLUSH_MS = 1500;

export interface LeaveProbeOptions {
  scope?: LeaveScope;
  /** Drops the unsaved work once the user agreed to lose it. */
  discard?: () => void;
  /** Names the unsaved files the quit question lists; a probe without it never holds a quit. */
  unsavedNames?: () => string[];
  /** Writes the pending work now (a design edit's drafts); a quit awaits it instead of asking. */
  flush?: () => Promise<unknown>;
}

export interface LeaveGuard {
  /** Registers a probe; returns the unregister. */
  register: (isDirty: () => boolean, options?: LeaveProbeOptions) => () => void;
  /** A registered probe's answer changed (an edit, a save): the quit watch re-reads. */
  changed: () => void;
}

export interface LeaveProbe {
  isDirty: () => boolean;
  scope: LeaveScope;
  discard?: (() => void) | undefined;
  unsavedNames?: (() => string[]) | undefined;
  flush?: (() => Promise<unknown>) | undefined;
}

export interface LeaveGuardRegistry {
  guard: LeaveGuard;
  /** Whether any registered page has unsaved work (a cheap test before `blocking`). */
  dirty: () => boolean;
  /** The first page with unsaved work that the move from `prev` to `next` takes the user away from. */
  blocking: (prev: Placement, next: Placement) => LeaveProbe | null;
  /** Files with unsaved edits across every probe that names them (what a quit would throw away). */
  unsavedNames: () => string[];
  /** A dirty probe can still write its work by itself (a quit need not ask about it). */
  flushable: () => boolean;
  /** Writes every flushable dirty probe's work; resolves when done or after `boundMs`, whichever is first. */
  flushPending: (boundMs?: number) => Promise<void>;
  /** Calls `listener` whenever a probe registers, unregisters or reports a change; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void;
}

export function createLeaveGuardRegistry(): LeaveGuardRegistry {
  const probes: LeaveProbe[] = [];
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  return {
    guard: {
      register: (isDirty, options) => {
        const probe: LeaveProbe = {
          isDirty,
          scope: options?.scope ?? "agents",
          discard: options?.discard,
          unsavedNames: options?.unsavedNames,
          flush: options?.flush
        };
        probes.push(probe);
        notify();
        return () => {
          const index = probes.lastIndexOf(probe);
          if (index >= 0) probes.splice(index, 1);
          notify();
        };
      },
      changed: notify
    },
    unsavedNames: () =>
      probes.flatMap((probe) =>
        probe.isDirty() && probe.unsavedNames ? probe.unsavedNames() : []
      ),
    flushable: () => probes.some((probe) => probe.flush && probe.isDirty()),
    flushPending: async (boundMs = QUIT_FLUSH_MS) => {
      const writes = probes.flatMap((probe) =>
        probe.flush && probe.isDirty() ? [probe.flush().catch(() => undefined)] : []
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      const bound = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, boundMs);
      });
      try {
        await Promise.race([Promise.all(writes), bound]);
      } finally {
        clearTimeout(timer);
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dirty: () => probes.some((probe) => probe.isDirty()),
    blocking: (prev, next) =>
      probes.find((probe) => probe.isDirty() && shellLeaves(probe.scope, prev, next)) ?? null
  };
}

export type Placement = Pick<AppShellState, "surface" | "chatProjectRoot">;

/**
 * Whether the move from `prev` to `next` takes the Agents editor into another
 * tab or project: it is kept for any other page (a run chat included), but not
 * across those.
 */
export function shellLeavesAgents(prev: Placement, next: Placement): boolean {
  return prev.surface !== next.surface || prev.chatProjectRoot !== next.chatProjectRoot;
}

export function shellLeaves(scope: LeaveScope, prev: Placement, next: Placement): boolean {
  return scope === "agents" && shellLeavesAgents(prev, next);
}
