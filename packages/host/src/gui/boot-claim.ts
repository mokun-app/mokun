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

/** The refusal on stderr for the person, then one line on stdout for the caller. */
function reportRefusal({ code, incumbent }: RefusedStart): void {
  const who = incumbent
    ? `pid ${incumbent.pid}, port ${incumbent.port}, instance ${incumbent.instanceId ?? "unknown"}`
    : "another start still under way";
  console.error(
    `[gui-server] not started: a Mokun runtime already serves this folder (${who}). ` +
      "Attach to it with `mokun runtime ensure`, or close the app that started it."
  );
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
