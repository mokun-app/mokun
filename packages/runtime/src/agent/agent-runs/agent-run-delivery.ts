// ── Run delivery ────────────────────────────────────────────────────────────
// Where a finished run's answer goes besides its chat. `deliver: [file]` puts
// it into the project library (`writeAgentRunToLibrary` is the one writer); a
// run is delivered once, the ledger remembers the file.
import { isTerminalStatus } from "./run-policy.js";
import { finalAnswerOf } from "../sub-agent/quiet-run.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { writeAgentRunToLibrary } from "../../chat/agent-run-library.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { StoreMessage } from "../../contracts/store-message.js";

import type { AgentRunLedger } from "./agent-run-ledger.js";

function deliverRunResult(input: {
  ledger: Pick<AgentRunLedger, "get" | "update">;
  entry: Pick<AgentCatalogEntry, "name" | "title" | "deliver">;
  sessionId: string;
  messages: readonly StoreMessage[];
  now?: Date;
}): void {
  const { ledger, entry, sessionId } = input;
  if (!entry.deliver?.includes("file")) return;
  const run = ledger.get(sessionId);
  if (!run || run.status !== "completed" || run.quiet || run.deliveredFile) return;
  const answer = finalAnswerOf(input.messages)?.trim();
  if (!answer) return;
  try {
    const written = writeAgentRunToLibrary({
      projectRoot: run.projectRoot,
      agent: entry.name,
      title: entry.title ?? entry.name,
      answer,
      at: input.now ?? new Date()
    });
    ledger.update(sessionId, { deliveredFile: written.ref });
  } catch (error) {
    noteSuppressedError("agent-run-delivery.file", error, "best-effort");
    ledger.update(sessionId, { deliveryError: unknownErrorMessage(error) });
  }
}

/**
 * Delivers when this run settles as completed — whenever that is (after the
 * send returned, or when a queued run finished later). Gives up when the run
 * ends otherwise or a newer run of the same chat replaced its record.
 */
export function deliverWhenCompleted(input: {
  ledger: Pick<AgentRunLedger, "get" | "update" | "onChange">;
  entry: Pick<AgentCatalogEntry, "name" | "title" | "deliver">;
  sessionId: string;
  startedAt: number;
  messages: () => readonly StoreMessage[];
}): void {
  if (!input.entry.deliver?.includes("file")) return;
  const attempt = () => {
    const run = input.ledger.get(input.sessionId);
    if (run && run.startedAt === input.startedAt && !isTerminalStatus(run.status)) return;
    off();
    if (run?.startedAt === input.startedAt)
      deliverRunResult({ ...input, messages: input.messages() });
  };
  const off = input.ledger.onChange(attempt);
  attempt();
}
