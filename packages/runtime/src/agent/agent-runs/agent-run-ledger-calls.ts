// ── What a run's calls leave in the ledger ──────────────────────────────────
// Which grants allowed them, and, of a dry run, what it would have done and
// which grants it would need.
import { permissionRuleIdentity } from "../../permissions/permission-rule-parse.js";
import type { DryRunNote } from "./dry-run.js";
import type { LedgerDb } from "./agent-run-ledger-db.js";
import type { LedgerRuns } from "./agent-run-ledger-runs.js";

/** @provenance design A repeated use of a grant notifies listeners at most this often. */
const GRANT_USE_NOTIFY_MS = 60_000;
/** @provenance cap Simulated calls one dry run records. */
const MAX_WOULD_DO = 200;
/** @provenance cap Grants one run records as used. */
const MAX_USED_GRANTS = 64;

export interface CallDeps {
  database: Pick<LedgerDb, "sql" | "rows" | "write" | "changed">;
  runs: Pick<LedgerRuns, "get" | "patch">;
}

/**
 * A call of the run was allowed by one of its agent's grants. The use is
 * kept per rule identity (`git :*` and `git:*` are one rule); rows written
 * under the raw text before are read by identity too (`grantLastUsedAt`).
 */
export function noteGrantUsed(
  { database, runs }: CallDeps,
  sessionId: string,
  rule: string,
  at: number
): void {
  database.write(() => {
    const run = runs.get(sessionId);
    if (!run) return;
    const identity = permissionRuleIdentity(rule);
    const previous = database.rows(
      "SELECT at FROM grant_use WHERE project_root = ? AND agent = ? AND rule = ?",
      run.projectRoot,
      run.agent,
      identity
    )[0]?.at as number | undefined;
    database
      .sql(
        `INSERT INTO grant_use (project_root, agent, rule, at) VALUES (?, ?, ?, ?)
         ON CONFLICT (project_root, agent, rule) DO UPDATE SET at = MAX(at, excluded.at)`
      )
      .run(run.projectRoot, run.agent, identity, at);
    if (!run.usedGrants?.some((used) => permissionRuleIdentity(used) === identity)) {
      const used = [...(run.usedGrants ?? []), rule].slice(0, MAX_USED_GRANTS);
      runs.patch([sessionId], { usedGrants: used });
    } else if (previous === undefined || at - previous > GRANT_USE_NOTIFY_MS) {
      database.changed();
    }
  }, undefined);
}

/** A call of a dry run: simulated ones become `wouldDo`, an uncovered rule a needed grant. */
export function noteDryCall(
  { database, runs }: CallDeps,
  sessionId: string,
  note: DryRunNote
): void {
  database.write(() => {
    const run = runs.get(sessionId);
    if (!run) return;
    const wouldDo = [...(run.wouldDo ?? [])];
    if (note.simulated && wouldDo.length < MAX_WOULD_DO) {
      wouldDo.push({
        tool: note.tool,
        label: note.label,
        ...(note.access && note.access !== "read" ? { access: note.access } : {}),
        rule: note.rule ?? note.tool,
        argsSummary: note.argsSummary
      });
    }
    const needed = run.neededGrants ?? [];
    const rule = note.rule;
    // A call the person skipped is not one they want the agent to be able to make unasked.
    const neededGrants =
      rule && !note.covered && !note.declined && !needed.includes(rule)
        ? [...needed, rule]
        : needed;
    if (wouldDo.length === (run.wouldDo?.length ?? 0) && neededGrants === needed) return;
    runs.patch([sessionId], { wouldDo, neededGrants });
  }, undefined);
}
