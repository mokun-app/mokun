/**
 * SQL and Redis statements, judged only where a client would execute them: in
 * its own arguments, in a pipeline feeding it, or in a here-document.
 */
import {
  segmentCommandWord,
  tokenizeSegment,
  splitShellCommandSegments
} from "./shell-command-segments.js";
import { parseShell } from "./shell-parse.js";
import type { Reason } from "./shell-safety-commands.js";

interface StatementRule {
  re: RegExp;
  reason: Reason;
}

const SQL_STATEMENTS: readonly StatementRule[] = [
  { re: /\bDROP\s+TABLE\b/i, reason: "ask.safety_reason.sql_drop_table" },
  { re: /\bDROP\s+(?:DATABASE|SCHEMA)\b/i, reason: "ask.safety_reason.sql_drop_database" },
  { re: /\bTRUNCATE\s+(?:TABLE\s+)?[\w"`[]/i, reason: "ask.safety_reason.sql_truncate_table" }
];
const REDIS_STATEMENTS: readonly StatementRule[] = [
  { re: /\bFLUSH(?:ALL|DB)\b/i, reason: "ask.safety_reason.redis_flush" }
];

/** Clients that execute statements given as arguments, piped in or heredoc'd. */
const STATEMENT_CLIENTS: Readonly<Record<string, readonly StatementRule[]>> = {
  psql: SQL_STATEMENTS,
  pgcli: SQL_STATEMENTS,
  mysql: SQL_STATEMENTS,
  mycli: SQL_STATEMENTS,
  mariadb: SQL_STATEMENTS,
  sqlite3: SQL_STATEMENTS,
  litecli: SQL_STATEMENTS,
  sqlcmd: SQL_STATEMENTS,
  duckdb: SQL_STATEMENTS,
  usql: SQL_STATEMENTS,
  snowsql: SQL_STATEMENTS,
  "clickhouse-client": SQL_STATEMENTS,
  "redis-cli": REDIS_STATEMENTS,
  "valkey-cli": REDIS_STATEMENTS
};

/** Clients whose first argument is the database file itself. */
const FILE_DATABASES: ReadonlySet<string> = new Set(["sqlite3", "duckdb"]);

export const isFileDatabase = (client: string): boolean => FILE_DATABASES.has(client);

/**
 * The one file the client's statements can reach, or null when the text does not
 * tell: an option in front, a statement that opens another database, a dot command.
 */
export function fileDatabaseOperand(client: string, args: readonly string[]): string | null {
  const [file, ...statements] = args;
  if (!isFileDatabase(client) || !file || /^-|:/.test(file)) return null;
  const opensMore = statements.some((text) =>
    /\b(?:ATTACH|COPY|LOAD|INSTALL)\b|^\s*\./im.test(text)
  );
  return opensMore ? null : file;
}

function firstMatch(rules: readonly StatementRule[], text: string): Reason | null {
  return rules.find(({ re }) => re.test(text))?.reason ?? null;
}

/** Statements in the client's own arguments (`psql -c '…'`, `sqlite3 db '…'`, `redis-cli flushall`). */
export function clientArgumentReason(segment: string): Reason | null {
  const word = segmentCommandWord(segment);
  const rules = Object.hasOwn(STATEMENT_CLIENTS, word) ? STATEMENT_CLIENTS[word] : undefined;
  return rules ? firstMatch(rules, tokenizeSegment(segment).join(" ")) : null;
}

/** Statements fed to a client by the rest of its pipeline (`echo '…' | psql`). */
export function pipedStatementReason(command: string): { reason: Reason; matched: string } | null {
  for (const step of splitShellCommandSegments(command, { splitPipes: false })) {
    const stages = splitShellCommandSegments(step);
    if (stages.length < 2) continue;
    for (const [index, stage] of stages.entries()) {
      const rules = STATEMENT_CLIENTS[segmentCommandWord(stage)];
      const feeders = stages.filter((_, other) => other < index).join("\n");
      const reason = rules ? firstMatch(rules, feeders) : null;
      if (reason) return { reason, matched: step };
    }
  }
  return null;
}

/** Statements in a here-document whose host command is, or pipes into, a client. */
export function heredocStatementReason(
  command: string
): { reason: Reason; matched: string } | null {
  for (const { body, hosts } of parseShell(command).heredocs) {
    const rules = hosts.map((host) => STATEMENT_CLIENTS[segmentCommandWord(host)]).find(Boolean);
    const reason = rules ? firstMatch(rules, body) : null;
    if (reason) return { reason, matched: hosts.join(" | ") };
  }
  return null;
}

/** Statements typed into a running task: its reader is unknown, so any client's keywords count. */
export function stdinStatementReason(input: string): Reason | null {
  return firstMatch(SQL_STATEMENTS, input) ?? firstMatch(REDIS_STATEMENTS, input);
}
