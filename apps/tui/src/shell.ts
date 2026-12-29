/** `!command`: the person's own command in the project folder, run by this terminal and not by the agent. */

import { spawn } from "node:child_process";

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
    stdio: ["ignore", "pipe", "pipe"]
  });
  const take = (chunk: string) => {
    output = (output + chunk).slice(-OUTPUT_LIMIT);
    app.refresh();
  };
  child.stdout.setEncoding("utf8").on("data", take);
  child.stderr.setEncoding("utf8").on("data", take);
  child.on("error", (error) => {
    state = error.message;
    app.refresh();
  });
  child.on("close", (code, signal) => {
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
      keys: [{ key: "ctrl+s", label: "add to message", run: insert }],
      end: true
    },
    () => void (state === "running" && child.kill())
  );
}
