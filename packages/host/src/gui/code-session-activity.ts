// ── What the Mac's code chats are doing, for the phone's drawer and notifications ──
// A code chat lives only in its repo's code runtime, so the chat runtime cannot see its
// status. Each code runtime that serves a phone writes the status flags of its live chats
// into its own lease (`companionActivity`, by session id — never a path, a title or a
// message), and the chat runtime folds every live lease's map into the `sessionActivity`
// it sends the phone: the rows, badges and notifications the phone has for chats then
// work for code chats too, with no second channel.
import { type FSWatcher, watch } from "node:fs";
import path from "node:path";

import {
  activityStatusOf,
  chatStatus,
  companionSettingsFile,
  followAllowCodeChats,
  isRecord,
  noteSuppressedError,
  projectSessionActivity,
  type SessionActivity
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { servesPhone } from "./phone-listener.js";
import { getRunDir } from "@mokun/runtime";
import {
  LEASE_HEARTBEAT_MS,
  listCodeLeaseActivity,
  updateLeaseActivity,
  type CodeLeaseActivity
} from "@mokun/runtime";

/** A chat's activity as the lease carries it: the flags, without the failure notice's text or check names. */
export type LeaseSessionActivity = Omit<SessionActivity, "error" | "pullRequest">;

type Outcome = NonNullable<SessionActivity["outcome"]>;
const OUTCOMES: ReadonlySet<unknown> = new Set<Outcome>([
  "completed",
  "blocked",
  "failed",
  "cancelled"
]);

/** The chats of a code runtime worth publishing: running, waiting on the user, or settled with an outcome. */
export function toLeaseActivity(
  activity: Record<string, SessionActivity>
): Record<string, LeaseSessionActivity> {
  const out: Record<string, LeaseSessionActivity> = {};
  for (const [id, { error: _text, pullRequest: _names, ...flags }] of Object.entries(activity)) {
    if (chatStatus(flags) === "idle" && !flags.outcome) continue;
    out[id] = flags;
  }
  return out;
}

/** A lease's activity read back from disk: only well-formed flags survive, whatever else the file holds. */
export function parseLeaseActivity(raw: unknown): Record<string, SessionActivity> {
  const out: Record<string, SessionActivity> = {};
  if (!isRecord(raw)) return out;
  for (const [id, row] of Object.entries(raw)) {
    if (!isRecord(row)) continue;
    const outcome = OUTCOMES.has(row.outcome) ? (row.outcome as Outcome) : null;
    const flags = {
      generating: row.generating === true,
      phase: typeof row.phase === "string" ? row.phase : "idle",
      pendingPermission: row.pendingPermission === true,
      pendingUserInput: row.pendingUserInput === true
    };
    out[id] = { status: activityStatusOf(flags), ...flags, ...(outcome ? { outcome } : {}) };
  }
  return out;
}

/**
 * Publishes this code runtime's conversations' activity into its lease whenever it changes.
 * Returns the stop function; the lease itself goes away with the runtime.
 */
export function startCodeActivityPublisher(
  ctx: Pick<GuiRuntimeContext, "sessionHost" | "workspaceHash" | "guiMode">
): () => void {
  let last = "";
  const publish = (): void => {
    const stores = ctx.sessionHost.liveScopes().map((scope) => scope.store);
    const activity = toLeaseActivity(projectSessionActivity(stores));
    const key = JSON.stringify(activity);
    if (key === last) return;
    last = key;
    updateLeaseActivity(ctx.workspaceHash, ctx.guiMode, activity);
  };
  publish();
  return ctx.sessionHost.onActivityChange(publish);
}

/** @provenance design — a lease write is a temp file plus a rename; the burst settles within this. */
const WATCH_COALESCE_MS = 100;

export interface CodeActivityFeedOptions {
  /** The Mac's "Allow code chats from your phone", read at every call. */
  allow: () => boolean;
  read?: () => CodeLeaseActivity[];
  /** Directories whose changes mean a lease or the switch changed; none: only the timer re-reads. */
  watchDirs?: readonly string[];
  /** How often leases are re-read when nothing changes on disk (a dead runtime stops writing). */
  pollMs?: number;
}

/**
 * Every live code runtime's chat activity, as the chat runtime merges it into the
 * `sessionActivity` its phone listener sends. Empty while code chats are off for the phone.
 */
export class CodeActivityFeed {
  private readonly listeners = new Set<() => void>();
  private cached: Record<string, SessionActivity> | null = null;
  private lastKey = "{}";
  private watchers: FSWatcher[] = [];
  private poll: ReturnType<typeof setInterval> | null = null;
  private coalesce: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: CodeActivityFeedOptions) {}

  current(): Record<string, SessionActivity> {
    if (!this.options.allow()) return {};
    this.cached ??= this.load();
    return this.cached;
  }

  /** Re-read the leases and tell subscribers when what they would see changed. */
  refresh(): void {
    this.cached = this.load();
    const key = JSON.stringify(this.current());
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  }

  private load(): Record<string, SessionActivity> {
    const rows = (this.options.read ?? listCodeLeaseActivity)();
    const merged: Record<string, SessionActivity> = {};
    for (const row of rows) Object.assign(merged, parseLeaseActivity(row.activity));
    return merged;
  }

  private start(): void {
    if (this.poll) return;
    this.poll = setInterval(() => this.refresh(), this.options.pollMs ?? LEASE_HEARTBEAT_MS);
    this.poll.unref?.();
    for (const dir of this.options.watchDirs ?? []) {
      try {
        const watcher = watch(dir, () => this.scheduleRefresh());
        watcher.on("error", (error) => noteSuppressedError("code-session-activity.watch", error));
        this.watchers.push(watcher);
      } catch (error) {
        noteSuppressedError("code-session-activity.watch", error, "probe"); // The timer still re-reads.
      }
    }
  }

  private scheduleRefresh(): void {
    if (this.coalesce) return;
    this.coalesce = setTimeout(() => {
      this.coalesce = null;
      this.refresh();
    }, WATCH_COALESCE_MS);
    this.coalesce.unref?.();
  }

  private stop(): void {
    if (this.poll) clearInterval(this.poll);
    if (this.coalesce) clearTimeout(this.coalesce);
    for (const watcher of this.watchers.splice(0)) watcher.close();
    this.poll = this.coalesce = null;
  }
}

/**
 * The chat runtime's feed of its Mac's code chats, for its phone listener. The phone
 * runtime owns the "Allow code chats" switch; its settings file is watched, so a flip
 * re-reads at once instead of at the next heartbeat. No-op for any other runtime.
 */
export function installCodeActivityFeed(
  ctx: Pick<GuiRuntimeContext, "guiMode" | "configDir" | "codeActivity">
): void {
  if (ctx.guiMode !== "chat" || !servesPhone()) return;
  ctx.codeActivity = new CodeActivityFeed({
    allow: followAllowCodeChats(ctx.configDir),
    watchDirs: [getRunDir(), path.dirname(companionSettingsFile(ctx.configDir))]
  });
}
