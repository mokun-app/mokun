/**
 * Programs that list the computer's processes see only the sandbox's own ones:
 * the profile hides the others because their arguments and environment hold
 * keys. They print nothing about it, so an empty list reads as "nothing runs".
 */
import { segmentCommandWord, splitShellCommandSegments } from "./shell/shell-command-segments.js";
import type { OsSandboxHelper } from "./os-sandbox-readiness.js";

const PROCESS_LISTERS: ReadonlySet<string> = new Set(["fuser", "lsof", "pgrep", "ps", "ss"]);

/** The note for a contained command that lists processes; "" for every other one. */
export function processViewNote(
  helper: OsSandboxHelper | undefined,
  command: string | undefined
): string {
  if ((helper !== "sandbox-exec" && helper !== "bwrap") || !command) return "";
  const program = splitShellCommandSegments(command)
    .map(segmentCommandWord)
    .find((word) => PROCESS_LISTERS.has(word));
  if (!program) return "";
  return `In this sandbox \`${program}\` sees only processes started by this command. One it does not list may still be running: to learn whether a port is in use, connect to it.`;
}
