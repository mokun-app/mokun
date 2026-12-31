import type { AgentDiagnosticWords } from "./agent-diagnostic-text-types.js";

/** Diagnostic sentences and row status labels in the catalog language "en". */
export const AGENT_DIAGNOSTIC_TEXT_EN: AgentDiagnosticWords = {
  problems: {
    needs_trust: {
      text: "You have not trusted this automation yet. Review it and trust it so it can run.",
      short: "Open the automation on your {host} and trust it first."
    },
    model_no_endpoint: {
      text: "No server address is set for the model {subject}.",
      short: "The model cannot be reached."
    },
    model_unreachable: {
      text: "The model {subject} cannot be reached.",
      short: "The model cannot be reached."
    },
    mcp_not_connected: {
      text: "{subject} is not connected.",
      short: "A connection the automation needs is not connected."
    },
    script_not_granted: {
      text: "The command {subject} is not allowed when unattended.",
      short: "Its command is not allowed when unattended. Allow it on your {host}."
    },
    folder_missing: {
      text: "The folder {subject} does not exist.",
      short: "A folder the automation watches is missing or unreadable."
    },
    folder_unreadable: {
      text: "Mokun cannot read the folder {subject}.",
      short: "A folder the automation watches is missing or unreadable."
    },
    agent_busy: { text: "The previous run is still going." },
    lane_busy: { text: "Another run is using the same model." },
    queue_removed: { text: "This queued run was removed before it started." },
    check_failed_again: {
      text: "The check {subject} failed again after this run.",
      short: "A check failed again after this run."
    },
    missed: { text: "Mokun was not running when it was due." },
    start_failed: { text: "The run could not be started." }
  },
  unknown: "Mokun cannot start this automation right now.",
  skippedMissed: "Skipped: Mokun was not running when it was due.",
  skippedBusy: "Skipped: the previous run was still going.",
  missedBecause: "Missed: {cause}",
  deliveryFailed: "The answer could not be saved as a file: {detail}",
  deliveryFailedShort: "The answer could not be saved as a file.",
  status: {
    waiting: "Waiting for you",
    needs_trust: "Needs your trust",
    failed: "Failed",
    paused: "Paused",
    needs_fix: "Needs a fix",
    running: "Running",
    completed: "Done",
    cancelled: "Ended",
    idle: "Not run yet"
  }
};
