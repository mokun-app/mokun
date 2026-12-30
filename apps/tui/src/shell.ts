/** `!command`: the person's own command in the project folder, run by this terminal and not by the agent. */

import { spawn } from "node:child_process";

import { killProcessGroup, trackProcessGroup } from "@mokun/runtime/platform/process-group";

import type { App } from "./app.js";
import { cleanText } from "./runtime/sanitize.js";
import { wrap } from "./ui/lines.js";
import type { ReaderOptions } from "./ui/reader.js";
import { paint } from "./ui/theme.js";

/** Characters of output kept; the end is what a failing command explains itself with. @provenance cap */
const OUTPUT_LIMIT = 200_000;

export function runShell(app: App, command: string): void {
  let output = "";
  let state = "running";
  const child = spawn(command, {
    cwd: app.folder,
    shell: process.env.SHELL || true,
    stdio: ["ignore", "pipe", "pipe"],
    // Its own group, so that stopping it ends what the shell started too.
    detached: process.platform !== "win32",
    windowsHide: true
  });
  const release = trackProcessGroup(child.pid);
  const take = (chunk: string) => {
    output = (output + chunk).slice(-OUTPUT_LIMIT);
    app.refresh();
  };
  child.stdout.setEncoding("utf8").on("data", take);
  child.stderr.setEncoding("utf8").on("data", take);
  child.on("error", (error) => {
    state = error.message;
    release();
    app.refresh();
  });
  child.on("close", (code, signal) => {
    release();
    state = signal ? `stopped (${signal})` : `exit ${code ?? "?"}`;
    app.refresh();
  });
  const insert = () => {
    close();
    const text = cleanText(output.trimEnd());
    app.prompt?.insertTextAtCursor(`\`${command}\` (${state}):\n`);
    app.prompt?.paste(`\`\`\`\n${text}\n\`\`\``);
    app.prompt?.insertTextAtCursor("\n");
  };
  let close = () => {};
  let aside = false;
  /** What is typed goes to the prompt. A box whose command still runs comes back after it. */
  const stepAside = (data: string) => {
    aside = state === "running";
    close();
    app.typeOn(data);
    if (!aside) return;
    app.say(`Still running: ${command} · its box comes back once this is sent or cleared`);
    const forget = app.whenEmptied(() => {
      if (app.hasOverlay()) return;
      forget();
      aside = false;
      show();
    });
  };
  const box: ReaderOptions = {
    title: `$ ${command}`,
    lines: (width) => [
      ...wrap(cleanText(output.trimEnd()) || "(no output)", width),
      "",
      state === "exit 0" ? paint.success("✓ done") : paint.warning(`● ${state}`)
    ],
    get keys() {
      return state === "running" ? [] : [{ key: "enter", label: "add to message", run: insert }];
    },
    escape: () => (state === "running" ? "stop" : "close"),
    onType: stepAside,
    end: true
  };
  const show = () => {
    ({ close } = app.reader(box, () => {
      if (state !== "running" || aside) return;
      killProcessGroup(child.pid);
      app.say(`Stopped: ${command}`);
    }));
  };
  show();
}
