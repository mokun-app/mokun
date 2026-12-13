/**
 * The kept write grant (`srt-win acl grant --persistent`) for a spawn site that
 * cannot await: the CLI call the library's async `grantWindowsAclPersistent`
 * makes, run synchronously.
 */

import { spawnSync } from "node:child_process";
import { buildUserToolEnv } from "../../platform/user-tool-env.js";

type SrtWinUtils =
  typeof import("@anthropic-ai/sandbox-runtime/dist/sandbox/windows-sandbox-utils.js");

export type KeptGrantOptions = Parameters<SrtWinUtils["grantWindowsAclPersistent"]>[0];

/**
 * A root's first kept grant walks its whole tree (the library's own bound for
 * `acl grant --persistent`).
 * @provenance external
 */
const KEPT_GRANT_TIMEOUT_MS = 600_000;

export function grantKeptSync(options: KeptGrantOptions): void {
  const spawn = options.srtWin;
  if (!spawn) throw new Error("srt-win is not resolved.");
  const result = spawnSync(
    spawn.exe,
    [
      ...spawn.prependArgs,
      "acl",
      "grant",
      "--holder-pid",
      String(options.holderPid ?? process.pid),
      "--sandbox-user-sid",
      options.sandboxUserSid,
      "--persistent"
    ],
    {
      input: JSON.stringify({
        read: options.read,
        write: options.write,
        denyRead: options.denyRead,
        denyWrite: options.denyWrite
      }),
      encoding: "utf8",
      timeout: KEPT_GRANT_TIMEOUT_MS,
      windowsHide: true,
      env: buildUserToolEnv()
    }
  );
  if (result.status !== 0) {
    throw new Error(
      `srt-win acl grant --persistent exited ${result.status}: ${result.stderr || result.stdout}`
    );
  }
}
