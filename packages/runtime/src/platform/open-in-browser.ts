import { spawn } from "node:child_process";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Argv-only openers: the URL never passes through a shell, so `&` and quotes stay data. */
function browserOpeners(url: string): Array<{ command: string; args: string[] }> {
  if (process.platform === "darwin") {
    return [
      { command: "open", args: [url] },
      { command: "open", args: ["-u", url] }
    ];
  }
  if (process.platform === "win32") {
    return [{ command: "rundll32", args: ["url.dll,FileProtocolHandler", url] }];
  }
  return [
    { command: "xdg-open", args: [url] },
    { command: "gio", args: ["open", url] }
  ];
}

export function openInBrowser(url: string): void {
  for (const attempt of browserOpeners(url)) {
    try {
      const child = spawn(attempt.command, attempt.args, { detached: true, stdio: "ignore" });
      child.on("error", (error) =>
        noteSuppressedError("open-in-browser.open#spawn", error, "probe")
      );
      child.unref();
      return;
    } catch (error) {
      noteSuppressedError("open-in-browser.open#try", error, "probe");
    }
  }
}
