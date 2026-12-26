/**
 * Readiness waits for `shell_wait`: a port accepting TCP or a URL answering
 * HTTP. The wait policy blocks polling loops (`while ! curl …; do sleep 1`)
 * because each poll burns a full provider turn — the primitive the policy
 * message promises but never delivered. These probes poll inside one tool
 * call, so a dev-server startup costs a single round-trip.
 */

import net from "node:net";

import { isEgressApproved } from "../../../approval/egress-approval.js";
import { classifyResolvedHostname } from "../../../../utils/url-guard.js";
import { isLoopbackHttpUrl } from "../../../../utils/loopback-host.js";
import { shellOutputTotalChars } from "../../../shell/shell-output-window.js";
import type { ShellTask } from "../../../shell/shell-task-types.js";
import { readModelShellWindow } from "../../../shell/terminal-text.js";
import { noteSuppressedError } from "../../../../utils/unknown-error.js";

const PROBE_INTERVAL_MS = 250;
const PORT_ATTEMPT_TIMEOUT_MS = 500;
const URL_ATTEMPT_TIMEOUT_MS = 2_000;

/** The task a readiness wait is for; read each round so a dead server ends the wait. */
export type WatchedShellTask = () => ShellTask | undefined;

export interface ShellReadinessWaitResult {
  ready: boolean;
  timedOut: boolean;
  waitedMs: number;
  detail: string;
  /** Set when the awaited task settled before (or instead of) the target answering. */
  task_status?: ShellTask["status"];
  exit_code?: number | null;
  signal?: string | null;
  output_tail?: string;
}

/** Loopback has two spellings; a dev server may bind either one only. */
const LOOPBACK_PROBE_HOSTS = ["127.0.0.1", "::1"] as const;

function probePortOnce(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const settle = (ok: boolean): void => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(PORT_ATTEMPT_TIMEOUT_MS);
    socket.once("connect", () => settle(true));
    socket.once("timeout", () => settle(false));
    socket.once("error", () => settle(false));
  });
}

async function probeLoopbackPort(port: number): Promise<boolean> {
  const answers = await Promise.all(LOOPBACK_PROBE_HOSTS.map((host) => probePortOnce(host, port)));
  return answers.some(Boolean);
}

/** Resolves after `ms`, or at once when `signal` aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

function settledTaskFields(task: ShellTask): Partial<ShellReadinessWaitResult> {
  const tail = readModelShellWindow(task, shellOutputTotalChars(task) - 8_000);
  return {
    task_status: task.status,
    exit_code: task.exitCode ?? null,
    signal: task.signal ?? null,
    output_tail: tail.text
  };
}

interface ReadinessPoll {
  /** What is awaited, for the result text ("port 3000"). */
  subject: string;
  probe: () => Promise<boolean>;
  task?: WatchedShellTask | undefined;
  readyDetail: string;
  timeoutDetail: string;
  /** The tool call's abort: a stopped run ends the poll instead of probing on. */
  signal?: AbortSignal | undefined;
}

/**
 * Poll `probe` until it answers, the budget runs out, or the awaited task
 * settles. A settled task wins over an answer: whatever answers then is
 * another process (a stale server on the port), never the task.
 */
async function pollUntilReady(
  poll: ReadinessPoll,
  timeoutMs: number
): Promise<ShellReadinessWaitResult> {
  const start = Date.now();
  const settledResult = async (task: ShellTask): Promise<ShellReadinessWaitResult> => {
    const answering = await poll.probe();
    const exit =
      task.exitCode === undefined || task.exitCode === null ? "" : ` (exit ${task.exitCode})`;
    return {
      ready: false,
      timedOut: false,
      waitedMs: Date.now() - start,
      detail: `the task ${task.status}${exit} before ${poll.subject} was served by it${
        answering ? `; ${poll.subject} answers, but from another process` : ""
      }`,
      ...settledTaskFields(task)
    };
  };
  while (Date.now() - start < timeoutMs && !poll.signal?.aborted) {
    const before = poll.task?.();
    if (before && before.status !== "running") return settledResult(before);
    if (await poll.probe()) {
      // A task that cannot bind dies within moments; confirm before calling a stale listener ready.
      if (poll.task) {
        await sleep(PROBE_INTERVAL_MS, poll.signal);
        const after = poll.task();
        if (after && after.status !== "running") return settledResult(after);
      }
      return {
        ready: true,
        timedOut: false,
        waitedMs: Date.now() - start,
        detail: poll.readyDetail
      };
    }
    await sleep(PROBE_INTERVAL_MS, poll.signal);
  }
  if (poll.signal?.aborted) {
    return {
      ready: false,
      timedOut: false,
      waitedMs: Date.now() - start,
      detail: `the wait for ${poll.subject} was cancelled`
    };
  }
  return {
    ready: false,
    timedOut: true,
    waitedMs: Date.now() - start,
    detail: poll.timeoutDetail
  };
}

/** Poll 127.0.0.1 and ::1 on `port` until one accepts a TCP connection, the task settles or the budget runs out. */
export function waitForPortReady(
  port: number,
  timeoutMs: number,
  task?: WatchedShellTask,
  signal?: AbortSignal
): Promise<ShellReadinessWaitResult> {
  return pollUntilReady(
    {
      subject: `port ${port}`,
      probe: () => probeLoopbackPort(port),
      task,
      signal,
      readyDetail: `port ${port} is accepting connections`,
      timeoutDetail: `port ${port} did not accept a connection within ${timeoutMs}ms`
    },
    timeoutMs
  );
}

/**
 * The probe runs from the runtime process, not the sandbox. By default it may
 * only reach this machine: an http(s) URL on a loopback host — `localhost`,
 * `*.localhost` (a dev server behind `app.localhost:5173`) or a loopback IP
 * literal, the same predicate `egressAskOf` asks by. Any other http(s) host
 * needs the user's approval for that URL (the permission middleware asks, see
 * `egress-approval.ts`). A host is judged by what it resolves to: a `*.localhost`
 * name that resolves elsewhere is not this machine, and a name resolving to
 * cloud metadata or a link-local address is refused even with the approval.
 */
async function readinessUrlRefusal(rawUrl: string): Promise<string | undefined> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    noteSuppressedError("shell-readiness-wait.readinessUrlRefusal", error, "probe");
    return "wait_for=url requires an absolute http(s) URL";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "wait_for=url requires an absolute http(s) URL";
  }
  const hostClass = await classifyResolvedHostname(parsed.hostname);
  if (hostClass === "metadata" || hostClass === "link-local") {
    return "wait_for=url never probes cloud metadata or link-local addresses";
  }
  if (hostClass === "loopback" || isEgressApproved("url_probe", rawUrl)) return undefined;
  return "wait_for=url probes this machine (http(s)://localhost, *.localhost, 127.0.0.1 or [::1]) unless the user approves another host; to check one, run the request with shell_exec escalate=true — the user is asked first";
}

/** A TLS verification failure still proves a TLS server answered the handshake. */
function isCertificateError(error: unknown): boolean {
  const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
  const code = (cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code);
}

async function probeUrlOnce(url: string, signal?: AbortSignal): Promise<boolean> {
  const attempt = AbortSignal.timeout(URL_ATTEMPT_TIMEOUT_MS);
  try {
    // A redirect is an answer too; following it could leave the machine.
    await fetch(url, {
      redirect: "manual",
      signal: signal ? AbortSignal.any([attempt, signal]) : attempt
    });
    // Any HTTP response — even 4xx/5xx — means a server is up and answering.
    return true;
  } catch (error) {
    // Dev servers on https://localhost carry self-signed certs. Verification
    // stays on; for a loopback host only, a rejected certificate counts as
    // "listening" because no request body or credential is sent.
    return isLoopbackHttpUrl(url) && isCertificateError(error);
  }
}

/** Poll a URL until it returns any HTTP response, the task settles or the budget runs out. */
export async function waitForUrlReady(
  url: string,
  timeoutMs: number,
  task?: WatchedShellTask,
  signal?: AbortSignal
): Promise<ShellReadinessWaitResult> {
  const refusal = await readinessUrlRefusal(url);
  if (refusal) return { ready: false, timedOut: false, waitedMs: 0, detail: refusal };
  return pollUntilReady(
    {
      subject: url,
      probe: () => probeUrlOnce(url, signal),
      task,
      signal,
      readyDetail: `${url} answered`,
      timeoutDetail: `${url} did not answer within ${timeoutMs}ms`
    },
    timeoutMs
  );
}

/**
 * `shell_wait` readiness branch: parse wait_for/port/url from the tool args
 * and answer with the probe result, or `undefined` when the wait is an exit
 * wait (the caller falls through to the task-status loop).
 */
export async function tryShellWaitReadiness(
  args: Record<string, unknown>,
  timeoutMs: number,
  taskId: string,
  task: WatchedShellTask,
  signal?: AbortSignal
): Promise<string | undefined> {
  const waitFor = typeof args.wait_for === "string" ? args.wait_for.trim() : "";
  const wantsPort = waitFor === "port" || (waitFor === "" && typeof args.port === "number");
  const wantsUrl = waitFor === "url" || (waitFor === "" && typeof args.url === "string");
  if ((wantsPort || wantsUrl) && !task()) {
    return JSON.stringify({ success: false, error: "task not found", task_id: taskId });
  }
  if (wantsPort) {
    const port = typeof args.port === "number" ? args.port : NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      return JSON.stringify({ success: false, error: "wait_for=port requires a valid port" });
    }
    const result = await waitForPortReady(port, timeoutMs, task, signal);
    return JSON.stringify({ success: result.ready, ...result, task_id: taskId });
  }
  if (wantsUrl) {
    const url = typeof args.url === "string" ? args.url.trim() : "";
    if (!url) return JSON.stringify({ success: false, error: "wait_for=url requires a url" });
    const result = await waitForUrlReady(url, timeoutMs, task, signal);
    return JSON.stringify({ success: result.ready, ...result, task_id: taskId });
  }
  return undefined;
}
