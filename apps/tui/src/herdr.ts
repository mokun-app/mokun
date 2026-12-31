/**
 * Tells herdr, a multiplexer for coding agents, how the chat in its pane stands: working, waiting
 * for the person, or ready. herdr also keeps the command that opens this chat again.
 */

import { execFile, spawn } from "node:child_process";

import type { ChatStoreView } from "../../tauri-gui/src/application/chat-store.js";

import type { App } from "./app.js";
import { cleanText } from "./runtime/sanitize.js";
import { resumeCommand } from "./session.js";

const NAME = "mokun";
/** A herdr that does not answer is given up on. @provenance design */
const REPORT_MS = 2000;
/** One line of herdr's list. @provenance design */
const MESSAGE_CHARS = 200;

export interface Herdr {
  /** Reports the chat when it stands differently than last reported. */
  sync(): void;
  /** Gives the pane back; outlives this process. */
  release(): void;
}

/** How herdr is reached; both ignore every failure. */
export interface HerdrCalls {
  report(args: string[], done: () => void): void;
  release(args: string[]): void;
}

function programCalls(program: string): HerdrCalls {
  return {
    report: (args, done) => {
      execFile(program, args, { timeout: REPORT_MS, windowsHide: true }, () => done());
    },
    release: (args) => {
      const child = spawn(program, args, { detached: true, stdio: "ignore", windowsHide: true });
      child.on("error", () => {}); // herdr clears a pane whose agent is gone
      child.unref();
    }
  };
}

function stateArgs(view: ChatStoreView): string[] {
  const { pendingPermission: permission, pendingUserInput: input } = view;
  if (!permission && !input) {
    return ["--state", view.stream.scalars.generating === true ? "working" : "idle"];
  }
  const asked = cleanText(permission?.presentation.title ?? input?.question ?? "");
  const message = [...asked.replace(/\s+/g, " ").trim()].slice(0, MESSAGE_CHARS).join("");
  // A leading dash would read as an option.
  const said = message && !message.startsWith("-") ? ["--message", message] : [];
  return ["--state", "blocked", ...said];
}

/** herdr refuses the whole report when an argument holds one of these. */
const REFUSED = /['\p{Cc}]/u;

function resumeArgs(view: ChatStoreView, folder: string, cwd: string): string[] {
  const command = resumeCommand(view, folder, cwd);
  if (!command || command.some((word) => REFUSED.test(word))) return [];
  return ["--agent-session-id", view.focusedSessionId!, "--", ...command];
}

/** Null outside herdr. */
export function createHerdr(
  app: App,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
  connect: (program: string) => HerdrCalls = programCalls
): Herdr | null {
  const { HERDR_ENV: inside, HERDR_BIN_PATH: program, HERDR_PANE_ID: pane } = env;
  if (inside !== "1" || !program || !pane) return null;
  const calls = connect(program);
  let last = 0;
  // herdr drops a report whose number is not above the last, also one of an earlier start.
  const from = () => {
    last = Math.max(Date.now(), last + 1);
    return [pane, "--source", NAME, "--agent", NAME, "--seq", String(last)];
  };
  let reported = "";
  let busy = false;
  let released = false;

  const sync = (): void => {
    if (busy || released) return;
    const view = app.view();
    const stands = [...stateArgs(view), ...resumeArgs(view, app.folder, cwd)];
    const key = JSON.stringify(stands);
    if (key === reported) return;
    reported = key;
    busy = true;
    calls.report(["pane", "report-agent", ...from(), ...stands], () => {
      busy = false;
      sync(); // only the latest of what changed meanwhile
    });
  };

  return {
    sync,
    release() {
      if (released) return;
      released = true;
      calls.release(["pane", "release-agent", ...from()]);
    }
  };
}
