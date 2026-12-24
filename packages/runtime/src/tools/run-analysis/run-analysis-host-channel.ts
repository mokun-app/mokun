/**
 * The analysis kernel's host → harness line channel. Requests and bridge replies
 * go on the child's stdin, except where the sandbox hands the child no stdin:
 * srt-win starts it through a second logon, and the child reads EOF at once.
 * There each line becomes a numbered file in an inbox folder inside the
 * kernel's writable out dir, which the harness reads in order (`_host_line`).
 */
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Writable } from "node:stream";

import { isWindowsSandboxSessionReady } from "../shell-sandbox/index.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** True when this process's spawns run under srt-win, whose children get no stdin. */
export function sandboxPassesNoStdin(): boolean {
  return process.platform === "win32" && isWindowsSandboxSessionReady();
}

/** The harness's end: `_host_line()` returns the host's next line. */
export const HARNESS_HOST_LINE = String.raw`
# The host's lines (requests, bridge replies) come on stdin, or, where the
# sandbox hands the child no stdin, as numbered files in MOKUN_PY_INBOX.
_INBOX = os.environ.get("MOKUN_PY_INBOX", "")
_INBOX_NEXT = [1]

def _host_line():
    if not _INBOX:
        return sys.stdin.readline()
    path = os.path.join(_INBOX, "%d.json" % _INBOX_NEXT[0])
    pause = 0.002
    while not os.path.exists(path):
        time.sleep(pause)
        pause = min(pause * 2, 0.05)
    _INBOX_NEXT[0] += 1
    with open(path, encoding="utf-8") as handle:
        return handle.read()
`;

export interface HostChannel {
  send(line: string): void;
  /** No more lines: the harness's `_host_line()` returns "" and it exits. */
  close(): void;
}

export function stdinChannel(stdin: Writable): HostChannel {
  return { send: (line) => stdin.write(`${line}\n`), close: () => stdin.end() };
}

/**
 * Lines as `1.json`, `2.json`, …: each is written under a temporary name and
 * renamed, so the harness never reads half a line; the one before is removed
 * once the next is written (the harness has read it by then). The folder is made
 * again before each line: the host empties the out dir after every request.
 */
export function inboxChannel(dir: string): HostChannel {
  let next = 1;
  return {
    close() {
      this.send("");
    },
    send(line) {
      mkdirSync(dir, { recursive: true });
      const target = path.join(dir, `${next}.json`);
      writeFileSync(`${target}.part`, line);
      renameSync(`${target}.part`, target);
      if (next > 1) {
        try {
          rmSync(path.join(dir, `${next - 1}.json`), { force: true });
        } catch (error) {
          noteSuppressedError("run-analysis-host-channel.prune", error, "best-effort");
        }
      }
      next += 1;
    }
  };
}
