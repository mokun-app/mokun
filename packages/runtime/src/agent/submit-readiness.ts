/**
 * Host readiness a submit waits for AFTER it was admitted — the user row is in
 * the transcript and the run is live (`generationPhase: "working"`) — and
 * before its tool surface and prompt are built: MCP / CodeGraph spawn, the
 * workspace boundary snapshot.
 *
 * Admission never waits on these: a slow MCP server holding the IPC
 * `sendMessage` reply makes the client time out while the server still sends,
 * and the user's retry sends the message twice.
 *
 * The wait is bounded ({@link SUBMIT_READINESS_BUDGET_MS}, all gates in
 * parallel) and fails open: a gate still pending at the budget keeps warming
 * in the background and the run proceeds with what is ready. Not-yet-connected
 * MCP servers are simply absent this submit (the tool block grows at its end
 * once they connect — the same path as a late MCP retry); a boundary scan that
 * has not landed leaves the pre-scan snapshot, which grants no extra read-only
 * roots (fail closed on access) and an empty workspace summary.
 */
import { withDeadline } from "../utils/deadline.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * Total wait of one submit for its readiness gates. Sized below every
 * client's patience for a visible "working" phase with no output, and above a
 * typical cold MCP + CodeGraph spawn (a few seconds); a slower gate warms in
 * the background for the next submit.
 * @provenance design
 */
export const SUBMIT_READINESS_BUDGET_MS = 20_000;

export interface SubmitReadinessGate {
  /** Short id for logs (`mcp`, `workspace-boundary`). */
  readonly name: string;
  /** Idempotent: settles at once when already ready. */
  wait(): Promise<void>;
  /** Own wait in place of the submit's budget: a gate that waits for a person, not a process. */
  readonly budgetMs?: number;
}

export interface SubmitReadinessReport {
  /** Gates still pending when the budget ran out. */
  pending: string[];
  /** Gates whose wait rejected (logged; the run proceeds without them). */
  failed: string[];
}

export async function awaitSubmitReadiness(
  gates: readonly SubmitReadinessGate[] | undefined,
  budgetMs: number = SUBMIT_READINESS_BUDGET_MS
): Promise<SubmitReadinessReport> {
  const report: SubmitReadinessReport = { pending: [], failed: [] };
  if (!gates || gates.length === 0) return report;
  const outcomes = await Promise.all(
    gates.map((gate) =>
      withDeadline(
        // A gate that throws synchronously fails open like one that rejects.
        Promise.resolve()
          .then(() => gate.wait())
          .then(
            () => "ready" as const,
            (error: unknown) => {
              console.warn(`[submit-readiness] ${gate.name} failed: ${unknownErrorMessage(error)}`);
              return "failed" as const;
            }
          ),
        gate.budgetMs ?? budgetMs,
        "pending" as const
      )
    )
  );
  outcomes.forEach((outcome, index) => {
    if (outcome === "pending") report.pending.push(gates[index]!.name);
    if (outcome === "failed") report.failed.push(gates[index]!.name);
  });
  if (report.pending.length > 0) {
    console.warn(`[submit-readiness] proceeding without: ${report.pending.join(", ")}`);
  }
  return report;
}
