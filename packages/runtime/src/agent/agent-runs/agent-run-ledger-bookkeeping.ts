// ── Agent run ledger bookkeeping ────────────────────────────────────────────
// The ledger's state that is not a run: schedule cursors, files already handed
// to a folder trigger, persistent chats, pauses, allowed reads, grant use.
import { permissionRuleIdentity } from "../../permissions/permission-rule-parse.js";
import type { AllowedReadHits } from "./grant-suggestions.js";

import type { LedgerDb } from "./agent-run-ledger-db.js";
import { capSeenFiles } from "./agent-run-ledger-store.js";

/** What tells a replaced file from the one a run already took. */
export interface FileSignature {
  size: number;
  mtimeMs: number;
}

/** What the bookkeeping reads and writes the ledger database through. */
type BookkeepingDb = Pick<LedgerDb, "db" | "sql" | "rows" | "write" | "changed">;

export class LedgerBookkeeping {
  constructor(private readonly database: BookkeepingDb) {}

  /** The persistent run chat of a `session: same` agent, if one was recorded. */
  sameChatOf(projectRoot: string, agent: string): string | undefined {
    const row = this.database.rows(
      "SELECT session_id FROM same_chats WHERE project_root = ? AND agent = ?",
      projectRoot,
      agent
    )[0];
    return row?.session_id as string | undefined;
  }

  setSameChat(projectRoot: string, agent: string, sessionId: string): void {
    this.database.write(() => {
      this.database
        .sql("INSERT OR REPLACE INTO same_chats (project_root, agent, session_id) VALUES (?, ?, ?)")
        .run(projectRoot, agent, sessionId);
      this.database.changed();
    }, undefined);
  }

  /** The user's pause of an agent (`undefined`: never decided); see `agentPauseKey`. */
  pausedOf(pauseKey: string): boolean | undefined {
    const row = this.database.rows("SELECT paused FROM pauses WHERE pause_key = ?", pauseKey)[0];
    return row ? row.paused === 1 : undefined;
  }

  setPaused(pauseKey: string, paused: boolean): void {
    this.database.write(() => {
      this.database
        .sql("INSERT OR REPLACE INTO pauses (pause_key, paused, at) VALUES (?, ?, ?)")
        .run(pauseKey, paused ? 1 : 0, Date.now());
      this.database.changed();
    }, undefined);
  }

  /** The reads the user allowed one at a time in runs of this agent. */
  allowedReadsOf(projectRoot: string, agent: string): AllowedReadHits {
    const row = this.database.rows(
      "SELECT hits FROM allowed_reads WHERE project_root = ? AND agent = ?",
      projectRoot,
      agent
    )[0];
    return row ? (JSON.parse(row.hits as string) as AllowedReadHits) : {};
  }

  setAllowedReads(projectRoot: string, agent: string, hits: AllowedReadHits): void {
    this.database.write(() => {
      this.database
        .sql("INSERT OR REPLACE INTO allowed_reads (project_root, agent, hits) VALUES (?, ?, ?)")
        .run(projectRoot, agent, JSON.stringify(hits));
      this.database.changed();
    }, undefined);
  }

  /**
   * Rule → epoch ms of the latest run that used it; a grant no run used is
   * absent. A rule is its identity (`permissionRuleIdentity`), whichever
   * spelling a row was written under, so older rows keep counting.
   */
  grantLastUsedAt(projectRoot: string, agent: string, rules: readonly string[]) {
    const latest = new Map<string, number>();
    for (const row of this.database.rows(
      "SELECT rule, at FROM grant_use WHERE project_root = ? AND agent = ?",
      projectRoot,
      agent
    )) {
      const identity = permissionRuleIdentity(row.rule as string);
      latest.set(identity, Math.max(latest.get(identity) ?? 0, row.at as number));
    }
    const out: Record<string, number> = {};
    for (const rule of rules) {
      const at = latest.get(permissionRuleIdentity(rule));
      if (at !== undefined) out[rule] = at;
    }
    return out;
  }

  lastScheduledAt(projectRoot: string, agent: string, triggerKey: string): string | undefined {
    const row = this.database.rows(
      "SELECT at FROM schedule_cursors WHERE project_root = ? AND agent = ? AND trigger_key = ?",
      projectRoot,
      agent,
      triggerKey
    )[0];
    return row?.at as string | undefined;
  }

  /**
   * Advances the cursor of a trigger to `iso` (a `toISOString()` time) unless
   * it already stands at that time or later; true when this call moved it. One
   * statement, so of two runtimes claiming one slot exactly one gets it.
   */
  claimSchedule(projectRoot: string, agent: string, triggerKey: string, iso: string): boolean {
    return this.database.write(() => {
      const result = this.database
        .sql(
          `INSERT INTO schedule_cursors (project_root, agent, trigger_key, at) VALUES (?, ?, ?, ?)
         ON CONFLICT (project_root, agent, trigger_key) DO UPDATE SET at = excluded.at
         WHERE schedule_cursors.at < excluded.at`
        )
        .run(projectRoot, agent, triggerKey, iso);
      const advanced = Number(result.changes) > 0;
      if (advanced) this.database.changed();
      return advanced;
    }, false);
  }

  /** The cursor only moves forward: a slot already handled is not handled again by a late writer. */
  setLastScheduledAt(projectRoot: string, agent: string, triggerKey: string, iso: string): void {
    this.claimSchedule(projectRoot, agent, triggerKey, iso);
  }

  /** The file is already known to the trigger with this size and mtime. */
  isSeen(triggerKey: string, file: string, sig: FileSignature): boolean {
    return (
      this.database.rows(
        "SELECT 1 AS hit FROM seen_files WHERE trigger_key = ? AND file = ? AND size = ? AND mtime_ms = ?",
        triggerKey,
        file,
        sig.size,
        sig.mtimeMs
      ).length > 0
    );
  }

  /** Files handed to a run: a later add event of the same file and signature is no news. */
  markSeen(triggerKey: string, files: ReadonlyArray<readonly [string, FileSignature]>): void {
    if (files.length === 0) return;
    this.database.write(() => {
      const insert = this.database.sql(
        "INSERT OR REPLACE INTO seen_files (trigger_key, file, size, mtime_ms) VALUES (?, ?, ?, ?)"
      );
      for (const [file, sig] of files) insert.run(triggerKey, file, sig.size, sig.mtimeMs);
      capSeenFiles(this.database.db, triggerKey);
      this.database.changed();
    }, undefined);
  }

  /**
   * Forgets the bookkeeping of agents and triggers that no longer exist, for
   * the project roots `served` names (another runtime's roots are not ours to
   * judge). `agents` are `<root>\n<agent>`, the key sets are the live
   * `lastScheduledAt` / folder-trigger keys.
   */
  prune(served: {
    roots: ReadonlySet<string>;
    agents: ReadonlySet<string>;
    scheduleKeys: ReadonlySet<string>;
    folderKeys: ReadonlySet<string>;
    /** An agent that left the catalog but whose definition file may still exist (an invalid edit is not a deletion). */
    retain?(root: string, agent: string): boolean;
  }): void {
    // Each table: the columns that name an owner, and what else keeps a row besides a live agent.
    const tables: Array<[string, string[], (key: string) => boolean]> = [
      [
        "schedule_cursors",
        ["project_root", "agent", "trigger_key"],
        (k) => served.scheduleKeys.has(k)
      ],
      ["same_chats", ["project_root", "agent"], () => true],
      ["grant_use", ["project_root", "agent"], () => true],
      ["allowed_reads", ["project_root", "agent"], () => true],
      ["seen_files", ["trigger_key"], (k) => served.folderKeys.has(k)],
      ["folder_baselines", ["trigger_key"], (k) => served.folderKeys.has(k)]
    ];
    this.database.write(() => {
      for (const [table, columns, keep] of tables) {
        for (const row of this.database.rows(
          `SELECT DISTINCT ${columns.join(", ")} FROM ${table}`
        )) {
          const values = columns.map((column) => row[column] as string);
          const key = values.join("\n");
          const [root = "", agent = ""] = key.split("\n");
          if (!served.roots.has(root) || served.retain?.(root, agent)) continue;
          if (keep(key) && served.agents.has(`${root}\n${agent}`)) continue;
          const where = columns.map((column) => `${column} = ?`).join(" AND ");
          this.database.sql(`DELETE FROM ${table} WHERE ${where}`).run(...values);
          this.database.changed();
        }
      }
      this.pruneDue(served);
    }, undefined);
  }

  /** Inside a prune: due occurrences of agents and triggers that are gone. */
  private pruneDue(served: Parameters<LedgerBookkeeping["prune"]>[0]): void {
    for (const row of this.database.rows(
      "SELECT DISTINCT project_root, agent, kind, trigger_key FROM due_occurrences"
    )) {
      const root = row.project_root as string;
      const agent = row.agent as string;
      const trigger = row.trigger_key as string;
      if (!served.roots.has(root) || served.retain?.(root, agent)) continue;
      const alive =
        served.agents.has(`${root}\n${agent}`) &&
        (row.kind === "schedule"
          ? served.scheduleKeys.has(`${root}\n${agent}\n${trigger}`)
          : served.folderKeys.has(trigger));
      if (alive) continue;
      this.database
        .sql("DELETE FROM due_occurrences WHERE project_root = ? AND agent = ? AND trigger_key = ?")
        .run(root, agent, trigger);
      this.database.changed();
    }
  }
}
