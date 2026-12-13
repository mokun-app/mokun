/**
 * The user's own terminal shell: which program, with which environment.
 *
 * Unlike the model's `shell_exec` it is not wrapped in the OS sandbox — the
 * user types there, the model cannot (`read_terminal` is read-only) — so
 * `git push`, `npm install` and ssh behave as in any terminal. The environment
 * is the user-tool one: login-shell PATH, with Mokun's own IPC / provider
 * credentials removed (`platform/run-user-command.ts` `buildUserToolEnv`).
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { buildUserToolEnv } from "../../../../platform/user-tool-env.js";
import {
  isCmdShell,
  resolveAgentShellExecutable
} from "../../../shell-sandbox/agent-shell-path.js";

export interface InteractiveShellPlan {
  file: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

const UTF8_LOCALE_RE = /utf-?8/i;

/** `$SHELL` when it names an installed program, else the platform's agent shell. */
function chooseShellProgram(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string {
  const preferred = env.SHELL?.trim();
  if (platform !== "win32" && preferred && path.isAbsolute(preferred) && existsSync(preferred)) {
    return preferred;
  }
  return resolveAgentShellExecutable();
}

function shellArgs(file: string, platform: NodeJS.Platform): string[] {
  if (platform === "win32") return isCmdShell(file) ? [] : ["--login", "-i"];
  return ["-l"];
}

/** A terminal needs a UTF-8 locale or the shell mangles every non-ASCII byte. */
function withTerminalEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, TERM: "xterm-256color", COLORTERM: "truecolor" };
  const localeSet = [out.LC_ALL, out.LC_CTYPE, out.LANG].some(
    (value) => typeof value === "string" && UTF8_LOCALE_RE.test(value)
  );
  if (!localeSet) {
    delete out.LC_ALL;
    out.LANG = platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8";
  }
  return out;
}

export function resolveInteractiveShell(
  platform: NodeJS.Platform = process.platform,
  baseEnv: NodeJS.ProcessEnv = buildUserToolEnv()
): InteractiveShellPlan {
  const file = chooseShellProgram({ ...process.env, ...baseEnv }, platform);
  return { file, args: shellArgs(file, platform), env: withTerminalEnv(baseEnv, platform) };
}
