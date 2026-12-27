// ── A GUI runtime's claim on its folder ────────────────────────────────────
import { hashWorkspace } from "@mokun/runtime";

import { registerHardShutdownHook } from "./hard-shutdown.js";
import { claimRuntimeSlot, type RefusedStart } from "./runtime-claim.js";
import { starterPid } from "./runtime-lifecycle.js";

/**
 * Exit status of a start refused because a runtime already serves the folder (`EX_TEMPFAIL`).
 * @provenance external
 */
export const EXIT_RUNTIME_TAKEN = 75;

/** One sentence a person can act on: a native app shows it as the reason its start failed. */
function refusalSentence({ code, incumbent }: RefusedStart): string {
  if (code === "runtime_starting") {
    return "Mokun did not start because another start of this folder is still under way, so try again in a moment.";
  }
  return incumbent?.lifetime === "clients"
    ? "Mokun did not start because a shared Mokun runtime already has this folder open, so close the terminals and windows using it and try again in a few minutes."
    : "Mokun did not start because another Mokun app already has this folder open, so close it there and try again.";
}

/** The refusal on stderr for the person, then one line on stdout for the caller. */
function reportRefusal(refused: RefusedStart): void {
  const { code, incumbent } = refused;
  console.error(refusalSentence(refused));
  // No top-level `port`: a client reading for the ready line must not take this for one.
  process.stdout.write(`${JSON.stringify({ refused: { code, incumbent } })}\n`);
}

/**
 * The release of this folder's boot lock, to be called once the lease is written; null when
 * the start is refused (already reported). An inert test host claims nothing.
 */
export async function claimBootFolder(workspaceRoot: string): Promise<(() => void) | null> {
  if (process.env.MOKUN_INERT === "1") return () => {};
  const claim = await claimRuntimeSlot({
    workspaceHash: hashWorkspace(workspaceRoot),
    mode: process.env.MOKUN_GUI_MODE === "chat" ? "chat" : "code",
    starterPid: starterPid()
  });
  if (!claim.won) {
    reportRefusal(claim);
    return null;
  }
  registerHardShutdownHook(claim.release);
  return claim.release;
}
