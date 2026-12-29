/** `!command`: the person's own command in the project folder, run by this terminal and not by the agent. */

import { spawn } from "node:child_process";

import { killProcessGroup, trackProcessGroup } from "@mokun/runtime/platform/process-group";

import type { App } from "./app.js";
import { cleanText } from "./runtime/sanitize.js";
import { wrap } from "./ui/lines.js";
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
    app.prompt?.insertTextAtCursor(`\`${command}\` (${state}):\n\`\`\`\n${text}\n\`\`\`\n`);
  };
  const { close } = app.reader(
    {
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
      end: true
    },
    () => {
      if (state !== "running") return;
      killProcessGroup(child.pid);
      app.say(`Stopped: ${command}`);
    }
  );
}
