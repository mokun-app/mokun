/**
 * The link between one xterm terminal and one runtime shell (`TerminalTaskApi`):
 * start, long-poll output into the terminal, raw keystrokes back (coalesced,
 * in order), resize, and kill on teardown.
 */

import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { TerminalTaskApi } from "./terminal-shell.js";

/**
 * One read's wait for output; below the runtime's own cap on it.
 * @provenance contract
 */
const READ_WAIT_MS = 10_000;
/**
 * Reads that may fail in a row before the shell counts as lost.
 * @provenance design
 */
const MAX_READ_FAILURES = 3;
/**
 * First retry delay after a failed read; grows linearly per failure.
 * @provenance design
 */
const FAILURE_BACKOFF_MS = 500;
export interface ShellEnd {
  exitCode: number | null;
  /** The shell could not be started or reached. */
  lost: boolean;
  /** The shell went with its runtime, not by itself. */
  gone: boolean;
}

const noop = (): void => undefined;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function announce(term: Terminal, text: string): void {
  term.write(`\r\n\u001b[2m[${text}]\u001b[0m\r\n`);
}

export function fitNowIfVisible(host: HTMLElement | null, fit: FitAddon | null): void {
  if (host && host.clientWidth > 0 && host.clientHeight > 0) fit?.fit();
}

/** Runs one shell for the terminal until it exits or `isCancelled`; resolves how it ended. */
async function runShell(
  term: Terminal,
  api: TerminalTaskApi,
  isCancelled: () => boolean,
  onTask: (taskId: string) => void
): Promise<ShellEnd> {
  const size = { cols: term.cols, rows: term.rows };
  const started = await api.start(size);
  onTask(started.taskId);
  // The terminal may have been fitted while the shell was starting.
  if (term.cols !== size.cols || term.rows !== size.rows) {
    void api.resize(started.taskId, term.cols, term.rows).catch(noop);
  }
  let offset = 0;
  let failures = 0;
  while (!isCancelled()) {
    try {
      const read = await api.read(started.taskId, offset, READ_WAIT_MS);
      failures = 0;
      offset = read.nextOffset ?? offset + read.output.length;
      if (read.output) term.write(read.output);
      // "killed" is the runtime ending the shell (it is shutting down, or the task was stopped
      // there); a shell that exits by itself reports another status.
      if (read.status !== "running") {
        return { exitCode: read.exitCode, lost: false, gone: read.status === "killed" };
      }
    } catch {
      failures += 1;
      if (failures >= MAX_READ_FAILURES) return { exitCode: null, lost: true, gone: true };
      await sleep(FAILURE_BACKOFF_MS * failures);
    }
  }
  return { exitCode: null, lost: false, gone: false };
}

export interface ShellLinkInput {
  term: Terminal;
  host: HTMLElement | null;
  fit: FitAddon | null;
  /** Read at call time, so a new `taskApi` identity needs no new shell. */
  api: () => TerminalTaskApi;
  /** Why the shell's runtime stopped answering, said in the terminal. */
  lostNote: () => string;
  onEnded: (end: ShellEnd) => void;
}

/** Opens a shell for `term`; the returned function ends it (kills the shell). */
export function attachShell(input: ShellLinkInput): () => void {
  const { term, host, fit, api, lostNote, onEnded } = input;
  let cancelled = false;
  let taskId: string | null = null;
  let pending = "";
  let flushing = false;
  const flush = async (): Promise<void> => {
    if (flushing || taskId === null) return;
    flushing = true;
    while (pending && !cancelled && taskId !== null) {
      const chunk = pending;
      pending = "";
      const ok = await api()
        .write(taskId, chunk)
        .catch(() => false);
      if (!ok) break;
    }
    flushing = false;
  };
  const typed = term.onData((data) => {
    pending += data;
    void flush();
  });
  const resized = term.onResize(({ cols, rows }) => {
    if (taskId !== null) void api().resize(taskId, cols, rows).catch(noop);
  });
  term.focus();
  fitNowIfVisible(host, fit);
  runShell(
    term,
    api(),
    () => cancelled,
    (id) => {
      if (cancelled) {
        // Closed while the shell was starting: it must not outlive the tab.
        void api().kill(id).catch(noop);
        return;
      }
      taskId = id;
      if (pending) void flush();
    }
  )
    .then((end) => {
      if (cancelled) return;
      if (end.lost) announce(term, lostNote());
      else if (end.exitCode === null) announce(term, uiText("inspector.terminal.closed"));
      else announce(term, uiText("inspector.terminal.exited", { code: end.exitCode }));
      onEnded(end);
    })
    .catch((error: unknown) => {
      if (cancelled) return;
      announce(
        term,
        uiText("inspector.terminal.startFailed", { error: unknownErrorMessage(error) })
      );
      onEnded({ exitCode: null, lost: true, gone: false });
    });
  return () => {
    cancelled = true;
    typed.dispose();
    resized.dispose();
    if (taskId !== null) void api().kill(taskId).catch(noop);
  };
}
