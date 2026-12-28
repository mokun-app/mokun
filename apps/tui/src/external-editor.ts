/** Writes the message in the person's own editor; the screen steps aside meanwhile. */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import type { TUI } from "@earendil-works/pi-tui";

/** The text as the editor left it; null when it ended with an error. */
export function editOutside(tui: TUI, text: string): string | null {
  const editor =
    process.env.VISUAL || process.env.EDITOR || (process.platform === "win32" ? "notepad" : "vi");
  const folder = mkdtempSync(path.join(os.tmpdir(), "mokun-message-"));
  const file = path.join(folder, "message.md");
  writeFileSync(file, text, { mode: 0o600 });
  tui.stop();
  try {
    // Through a shell: the variable may hold arguments, such as `code --wait`.
    const done = spawnSync(`${editor} "${file}"`, { shell: true, stdio: "inherit" });
    return done.status === 0 ? readFileSync(file, "utf8").replace(/\n$/, "") : null;
  } finally {
    rmSync(folder, { recursive: true, force: true });
    tui.start();
  }
}
