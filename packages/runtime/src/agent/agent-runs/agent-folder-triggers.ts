// ── Folder triggers ─────────────────────────────────────────────────────────
// A watched folder starts one run per batch of new files that match the
// trigger's pattern. A file that arrives is a due occurrence in the ledger
// until a run takes it, so a busy or blocked agent, a restart or a second
// runtime loses nothing. A file is handed over only once its size and mtime
// were the same at two looks a settle window apart (a copy in progress is not
// a file yet). A trigger the ledger sees for the first time takes none of the
// files already there; one it knows takes those that arrived while no runtime
// was watching. The folder is the run's read grant (`readFolders`). Watching
// goes through the workspace change feed, one watcher per folder shared with
// every other consumer.
import { statSync } from "node:fs";
import path from "node:path";
import { expandHome } from "../../workspace/workspace-path-resolve.js";
import { FILE_STABLE_MS } from "./due-policy.js";
import { folderTriggerMatcher } from "./folder-pattern.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  workspaceChangeFeed,
  type WorkspaceChangeBatch
} from "../../tools/workspace/workspace-change-feed.js";
import type { AgentTriggerDiagnosticWire } from "./agent-run-wire.js";
import type { FolderTrigger } from "../sub-agent/agent-definition-fields.js";

import { folderPathProblem } from "./folder-scope.js";
import { triggerProblemText, type TriggerProblem } from "./trigger-diagnostic-text.js";
import { scanFolder } from "./agent-folder-scan.js";
import {
  enrollFolder,
  forgetFiles,
  noteFiles,
  serveFolderPass,
  type FolderLedger,
  type FolderTarget
} from "./agent-folder-due.js";
import type { AgentRunRequest, AgentRunStart } from "./agent-run-start.js";
import type { ScheduledAgent } from "./agent-scheduler.js";

type FsEvent = { event: string; path: string };

export interface FolderFeed {
  readonly watching: boolean;
  onEvent(listener: (event: FsEvent) => void): () => void;
  onSettled(listener: (batch: WorkspaceChangeBatch) => void): () => void;
}

export interface FolderTriggerDeps {
  agents(): ScheduledAgent[];
  home(agent: ScheduledAgent): { projectId: string; root: string };
  startRun: (request: AgentRunRequest) => Promise<AgentRunStart>;
  /** A paused agent drops its folder files; they are not replayed on resume. */
  paused(agent: ScheduledAgent): boolean;
  /** Only the scheduler's owner starts runs; another runtime of the config dir only notes files. */
  active(): boolean;
  ledger: FolderLedger;
  onDiagnostics(list: AgentTriggerDiagnosticWire[]): void;
  /** Test seam — production uses `workspaceChangeFeed`. */
  feedFor?(folder: string): FolderFeed;
}

interface Watch {
  target: FolderTarget;
  recursive: boolean;
  matches: (relativePath: string) => boolean;
  stop: () => void;
  /** Folder-relative paths with an event since the last settled batch. */
  fresh: Set<string>;
  /** Absolute paths that are due: a `change` of one of them is a reason to look again. */
  due: Set<string>;
  serving: boolean;
  /** A serve was asked for while one ran: it goes once more, forced when that ask was. */
  again: { forced: boolean } | null;
  /** Fires when a file that was still changing may have settled. */
  recheck: ReturnType<typeof setTimeout> | null;
}

function isDirectoryPath(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch (error) {
    noteSuppressedError("agent-folder-triggers.stat", error, "probe");
    return false;
  }
}

/** Identity of a folder trigger: its agent's run scope plus what it watches. */
export function folderTriggerKey(homeRoot: string, agent: string, trigger: FolderTrigger): string {
  return [homeRoot, agent, trigger.path, trigger.pattern ?? "", trigger.recursive].join("\n");
}

export class AgentFolderTriggers {
  private readonly watches = new Map<string, Watch>();
  /** Folders that are not there right now; re-judged on every sync. */
  private missing = new Map<string, AgentTriggerDiagnosticWire>();
  /** Watchers that failed to start or gave up; kept until the trigger goes. */
  private readonly failed = new Map<string, AgentTriggerDiagnosticWire>();
  private lastPublished = "";

  constructor(private readonly deps: FolderTriggerDeps) {}

  /** Match the watchers to the current definitions; re-checks folders that were missing. */
  sync(): void {
    const wanted = new Map<string, { agent: ScheduledAgent; trigger: FolderTrigger }>();
    for (const agent of this.deps.agents()) {
      for (const trigger of agent.entry.triggers ?? []) {
        if (trigger.kind === "folder") wanted.set(this.keyOf(agent, trigger), { agent, trigger });
      }
    }
    for (const key of [...this.watches.keys(), ...this.failed.keys()]) {
      if (!wanted.has(key)) this.drop(key);
    }
    const missing = new Map<string, AgentTriggerDiagnosticWire>();
    for (const [key, { agent, trigger }] of wanted) {
      const folder = path.resolve(expandHome(trigger.path));
      const existing = this.watches.get(key);
      if (existing) existing.target.agent = agent;
      const problem = folderPathProblem(trigger.path);
      if (problem) {
        missing.set(
          key,
          this.diagnostic(agent, { code: `folder_${problem}`, subject: trigger.path })
        );
        this.drop(key);
      } else if (!isDirectoryPath(folder)) {
        missing.set(key, this.diagnostic(agent, { code: "folder_missing", subject: folder }));
        this.drop(key);
      } else if (!existing && !this.failed.has(key)) {
        this.watchFolder(key, agent, trigger, folder);
      }
    }
    this.missing = missing;
    this.publish();
  }

  /**
   * Hands due files to runs: every trigger with a file that is due, when its
   * retry wait ran out — or at once with `force` (the agent that blocked it is
   * free). One ledger read when nothing is due; no folder is scanned.
   */
  serve(options: { force?: boolean } = {}): void {
    const keys = new Set(
      this.deps.ledger.dueOccurrences({ kind: "folder" }).map((row) => row.triggerKey)
    );
    for (const watch of this.watches.values()) {
      if (keys.has(watch.target.key)) void this.serveWatch(watch, options.force === true);
    }
  }

  stop(): void {
    for (const watch of this.watches.values()) this.halt(watch);
    this.watches.clear();
    this.failed.clear();
    this.missing.clear();
  }

  private keyOf(agent: ScheduledAgent, trigger: FolderTrigger): string {
    return folderTriggerKey(this.deps.home(agent).root, agent.entry.name, trigger);
  }

  private halt(watch: Watch): void {
    watch.stop();
    if (watch.recheck) clearTimeout(watch.recheck);
    watch.recheck = null;
  }

  private drop(key: string): void {
    const watch = this.watches.get(key);
    if (watch) this.halt(watch);
    this.watches.delete(key);
    this.failed.delete(key);
  }

  private diagnostic(agent: ScheduledAgent, problem: TriggerProblem): AgentTriggerDiagnosticWire {
    return {
      agent: agent.entry.name,
      title: agent.entry.title ?? agent.entry.name,
      projectId: this.deps.home(agent).projectId,
      ...problem,
      message: triggerProblemText(problem)
    };
  }

  private publish(): void {
    const list = [...this.missing.values(), ...this.failed.values()];
    const signature = JSON.stringify(list);
    if (signature === this.lastPublished) return;
    this.lastPublished = signature;
    this.deps.onDiagnostics(list);
  }

  private watchFolder(
    key: string,
    agent: ScheduledAgent,
    trigger: FolderTrigger,
    folder: string
  ): void {
    const watch: Watch = {
      target: { agent, projectRoot: this.deps.home(agent).root, folder, key },
      recursive: trigger.recursive === true,
      matches: folderTriggerMatcher(trigger),
      stop: () => {},
      fresh: new Set(),
      due: new Set(),
      serving: false,
      again: null,
      recheck: null
    };
    try {
      const feed = (this.deps.feedFor ?? workspaceChangeFeed)(folder);
      const offEvent = feed.onEvent((event) => this.onEvent(watch, event));
      const offSettled = feed.onSettled((batch) => this.settled(key, watch, feed, batch));
      watch.stop = () => {
        offEvent();
        offSettled();
      };
      if (!feed.watching) throw new Error("the folder watcher did not start");
    } catch (error) {
      noteSuppressedError("agent-folder-triggers.watch", error, "best-effort");
      watch.stop();
      this.failed.set(
        key,
        this.diagnostic(agent, {
          code: "folder_unwatchable",
          subject: folder,
          detail: unknownErrorMessage(error)
        })
      );
      return;
    }
    this.watches.set(key, watch);
    this.enroll(watch);
  }

  /** Only an `add` makes a file news; a `change` matters for a file already waiting. */
  private onEvent(watch: Watch, event: { event: string; path: string }): void {
    if (!watch.matches(event.path)) return;
    const waiting = watch.due.has(path.join(watch.target.folder, event.path));
    if (event.event === "add" || (event.event === "change" && waiting)) watch.fresh.add(event.path);
  }

  private absolute(watch: Watch, relative: Iterable<string>): string[] {
    return [...relative].map((rel) => path.join(watch.target.folder, rel));
  }

  private scanned(watch: Watch): string[] {
    return this.absolute(watch, scanFolder(watch.target.folder, watch.matches, watch.recursive));
  }

  /** The watcher's first look at the folder, then whatever is due is served. */
  private enroll(watch: Watch): void {
    const paused = this.deps.paused(watch.target.agent);
    enrollFolder(this.deps.ledger, watch.target, this.scanned(watch), { paused, now: Date.now() });
    this.refreshDue(watch);
    void this.serveWatch(watch, true);
  }

  private settled(key: string, watch: Watch, feed: FolderFeed, batch: WorkspaceChangeBatch): void {
    if (batch.overflow && !feed.watching && !this.failed.has(key)) {
      const stopped = { code: "watch_stopped", subject: watch.target.folder } as const;
      this.failed.set(key, this.diagnostic(watch.target.agent, stopped));
      this.publish();
    }
    const touched = new Set(this.absolute(watch, watch.fresh));
    watch.fresh.clear();
    // A burst beyond the batch lost its itemised paths: the folder itself is the list.
    if (batch.overflow && feed.watching) for (const file of this.scanned(watch)) touched.add(file);
    if (this.deps.paused(watch.target.agent)) {
      forgetFiles(this.deps.ledger, watch.target, touched);
      watch.due.clear();
      return;
    }
    noteFiles(this.deps.ledger, watch.target, touched, Date.now());
    this.refreshDue(watch);
    void this.serveWatch(watch, true);
  }

  private refreshDue(watch: Watch): void {
    const { ledger } = this.deps;
    watch.due = new Set(
      ledger.dueOccurrences({ kind: "folder", triggerKey: watch.target.key }).map((r) => r.target)
    );
  }

  /** Looks again after a settle window, for files that were still changing. */
  private recheckLater(watch: Watch): void {
    if (watch.recheck) return;
    watch.recheck = setTimeout(() => {
      watch.recheck = null;
      void this.serveWatch(watch, false);
    }, FILE_STABLE_MS);
    watch.recheck.unref?.();
  }

  /** A paused agent forgets what is due; a folder the allow-list now refuses drops the trigger. True when nothing may start. */
  private refused(watch: Watch): boolean {
    const { ledger } = this.deps;
    const { target } = watch;
    const rows = ledger.dueOccurrences({ kind: "folder", triggerKey: target.key });
    if (this.deps.paused(target.agent)) {
      forgetFiles(
        ledger,
        target,
        rows.map((row) => row.target)
      );
    } else if (folderPathProblem(target.folder)) {
      // A link swapped in since the watcher started must not carry a run into a folder the allow-list refuses.
      ledger.settleDue(rows);
      this.sync();
    } else {
      return false;
    }
    watch.due.clear();
    return true;
  }

  private async serveWatch(watch: Watch, force: boolean): Promise<void> {
    if (!this.deps.active()) return;
    if (watch.serving) {
      watch.again = { forced: force || watch.again?.forced === true };
      return;
    }
    watch.serving = true;
    try {
      let forced = force;
      for (;;) {
        const again = watch.again;
        watch.again = null;
        forced = forced || again?.forced === true;
        if (this.refused(watch)) return;
        const pass = await serveFolderPass(
          { ledger: this.deps.ledger, startRun: this.deps.startRun },
          watch.target,
          { force: forced, now: Date.now() }
        );
        this.refreshDue(watch);
        if (pass.unstable) this.recheckLater(watch);
        if (!pass.started && !watch.again) return;
      }
    } finally {
      watch.serving = false;
    }
  }
}
