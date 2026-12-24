/**
 * Platform commands that write the clipboard's image to a scratch PNG. The scratch
 * path reaches each command as data (an `osascript` argv item, an environment
 * variable for PowerShell), never as text inside the script, so no path can end
 * a string literal and add statements.
 */

import { execFile as execFileCallback } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import { unknownErrorStderr } from "../utils/unknown-error.js";

const execFile = promisify(execFileCallback);

/**
 * Safety cap on one clipboard read. A paste is user-driven and rare, and an
 * empty clipboard answers at once, so there is no repeated cost to learn from.
 * @provenance cap
 */
const CLIPBOARD_TIMEOUT_MS = 5_000;
const CLIPBOARD_EXEC = { timeout: CLIPBOARD_TIMEOUT_MS };

/** `-e` lines of the AppleScript; the output path is `item 1 of argv`. */
export const MAC_CLIPBOARD_SCRIPT_LINES: readonly string[] = [
  "on run argv",
  'set imageData to the clipboard as "PNGf"',
  "set fileRef to open for access POSIX file (item 1 of argv) with write permission",
  "set eof fileRef to 0",
  "write imageData to fileRef",
  "close access fileRef",
  "end run"
];

export const MAC_CLIPBOARD_ARGS = (outPath: string): string[] => [
  ...MAC_CLIPBOARD_SCRIPT_LINES.flatMap((line) => ["-e", line]),
  outPath
];

const WINDOWS_CLIPBOARD_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
if ([System.Windows.Forms.Clipboard]::ContainsImage()) {
  $img = [System.Windows.Forms.Clipboard]::GetImage()
  $img.Save($env:MOKUN_CLIP_PATH, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output "saved"
}
`;

export interface ClipboardImageWriter {
  /** Names the writer in suppressed-error notes. */
  site: string;
  /** True when the command may have written `outPath`. */
  write: (outPath: string) => Promise<boolean>;
  /** An error that is a failure of the read itself, not an empty clipboard. */
  isFatal?: (error: unknown) => boolean;
}

async function writeFromBinaryStdout(command: string, args: string[], outPath: string) {
  const { stdout } = await execFile(command, args, CLIPBOARD_EXEC);
  if (!stdout || stdout.length === 0) return false;
  await writeFile(outPath, Buffer.from(stdout, "binary"));
  return true;
}

const MAC_NO_IMAGE_MARKERS = ["-1700", "-128", "can't convert"];

/** Writers to try, in order, on `platform`; empty where no native image read exists. */
export function clipboardImageWriters(platform: NodeJS.Platform): ClipboardImageWriter[] {
  if (platform === "darwin") {
    return [
      {
        site: "media-service.clipboard.osascript",
        write: async (outPath) => {
          await execFile("osascript", MAC_CLIPBOARD_ARGS(outPath), CLIPBOARD_EXEC);
          return true;
        },
        isFatal: (error) => {
          const stderr = unknownErrorStderr(error);
          return !MAC_NO_IMAGE_MARKERS.some((marker) => stderr.includes(marker));
        }
      }
    ];
  }
  if (platform === "linux") {
    return [
      {
        site: "media-service.clipboard.wl-paste",
        write: (outPath) => writeFromBinaryStdout("wl-paste", ["--type", "image"], outPath)
      },
      {
        site: "media-service.clipboard.xclip",
        write: (outPath) =>
          writeFromBinaryStdout(
            "xclip",
            ["-selection", "clipboard", "-target", "image/png", "-o"],
            outPath
          )
      }
    ];
  }
  if (platform === "win32") {
    return [
      {
        site: "media-service.clipboard.powershell",
        write: async (outPath) => {
          const { stdout } = await execFile(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_CLIPBOARD_SCRIPT],
            { ...CLIPBOARD_EXEC, env: buildUserToolEnv({ MOKUN_CLIP_PATH: outPath }) }
          );
          return stdout.includes("saved");
        }
      }
    ];
  }
  return [];
}
