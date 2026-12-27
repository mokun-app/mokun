/**
 * One transcript page, restored and migrated like a full restore. Migration reads whole turns
 * (a turn's steps, sources and tool arguments may lie on a neighbouring page), so it runs over
 * the page plus the rows that complete its turns; only the page's rows are returned.
 */
import type { DatabaseSync } from "node:sqlite";

import { migrateTurnPresentations } from "../agent/presentation/turn-presentation-migrate.js";
import { isLegacySubAgentRow } from "../agent/presentation/sub-agent-legacy-runs.js";
import { lacksSubAgentLink } from "../agent/presentation/sub-agent-links.js";
import type { StoreMessage } from "../contracts/store-message.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { SessionData } from "./session-data.js";
import { selectTurnNeighbours, type RestorableMessagePage } from "./session-db-messages.js";
import { restoreMessageAs } from "./session-restore.js";

type PageRows = RestorableMessagePage["messages"];

function restoreRows(rows: PageRows, idPrefix: string): StoreMessage[] {
  const messages: StoreMessage[] = [];
  for (const entry of rows) {
    try {
      const message = JSON.parse(entry.json) as SessionData["messages"][number];
      messages.push(restoreMessageAs(message, entry.restoreIndex, idPrefix));
    } catch (error) {
      noteSuppressedError("session-page-restore.restoreRows", error, "probe");
    }
  }
  return messages;
}

export function restoreMigratedPage(
  db: DatabaseSync,
  id: string,
  rows: PageRows,
  idPrefix: string
): StoreMessage[] {
  if (rows.length === 0) return [];
  const page = restoreRows(rows, idPrefix);
  const bounds = { first: rows[0]!.restoreIndex, last: rows.at(-1)!.restoreIndex };
  let around = selectTurnNeighbours(db, id, bounds, false);
  let before = restoreRows(around.before, idPrefix);
  let after = restoreRows(around.after, idPrefix);
  // A run's lines and its spawn row may lie turns apart: such a page reads the whole transcript.
  const spansTurns = (row: StoreMessage) => lacksSubAgentLink(row) || isLegacySubAgentRow(row);
  if ([...before, ...page, ...after].some(spansTurns)) {
    around = selectTurnNeighbours(db, id, bounds, true);
    before = restoreRows(around.before, idPrefix);
    after = restoreRows(around.after, idPrefix);
  }
  const migrated = migrateTurnPresentations([...before, ...page, ...after]).messages;
  return migrated.slice(before.length, before.length + page.length);
}
