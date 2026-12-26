/**
 * Where an automation's delivered answers sit in a project library:
 * `library/agent-runs/<agent>/<date-time>.md`. The one reader and builder of
 * that layout — the writer (`agent-run-library.ts`) and the file listings
 * (`library-origin.ts`) both go through it.
 */

import { CHAT_LIBRARY_DIR } from "../workspace/chat-session-layout.js";

export const AGENT_RUNS_LIBRARY_DIR = "agent-runs";

/** The library ref of one delivered answer. */
export function agentRunLibraryRef(agent: string, fileName: string): string {
  return `${CHAT_LIBRARY_DIR}/${AGENT_RUNS_LIBRARY_DIR}/${agent}/${fileName}`;
}

/** The automation a library ref was delivered by; null for any ref outside `library/agent-runs/<agent>/`. */
export function automationOfLibraryRef(ref: string): string | null {
  const [library, top, agent, file] = ref.split("/");
  return library === CHAT_LIBRARY_DIR && top === AGENT_RUNS_LIBRARY_DIR && agent && file
    ? agent
    : null;
}
