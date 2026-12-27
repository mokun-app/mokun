import type { IncomingMessage, ServerResponse } from "node:http";
import type { IpcRequest, IpcResponse } from "./protocol.js";
import type { IpcError } from "./browser.js";
import { IpcActionAbortedError, resolveIpcActionDeadlineMs } from "./ipc-action-deadline.js";
import { IpcRequestError } from "./ipc-request-error.js";
import { answerJson } from "./ipc-crash-boundary.js";
import { errorTextFor } from "./companion-error-text.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

const MAX_ACTION_PAYLOAD_SIZE = 50 * 1024 * 1024; // @provenance cap
/**
 * How long an oversized request body is drained before its socket is destroyed.
 * @provenance cap
 */
const OVERSIZE_DRAIN_MS = 10_000;

/** `signal` fires when the caller gave up (disconnect or server deadline). */
export type IpcActionExecutor = (
  method: string,
  params: unknown,
  sessionId?: string,
  signal?: AbortSignal
) => Promise<unknown>;

export interface IpcActionBodyOptions {
  /** Fires when the client disconnected before the answer was written. */
  signal?: AbortSignal;
  /** Server deadline per method (default `resolveIpcActionDeadlineMs`). */
  deadlineMs?: (method: string) => number;
}

export interface IpcActionBodyResult {
  status: number;
  response: IpcResponse;
}

export async function executeIpcActionBody(
  body: string,
  executeAction: IpcActionExecutor,
  options: IpcActionBodyOptions = {}
): Promise<IpcActionBodyResult> {
  let requestId = extractRequestId(body);
  try {
    const parsed = parseEnvelope(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new IpcRequestError(400, "IPC request must be an object");
    }
    const request = parsed as Partial<IpcRequest>;
    if (typeof request.id !== "string" || request.id.length === 0) {
      throw new IpcRequestError(400, "IPC request id must be a non-empty string");
    }
    if (typeof request.method !== "string" || request.method.length === 0) {
      throw new IpcRequestError(400, "IPC request method must be a non-empty string");
    }
    if (request.sessionId !== undefined && typeof request.sessionId !== "string") {
      throw new IpcRequestError(400, "IPC request sessionId must be a string");
    }
    requestId = request.id;
    const { method, params, sessionId } = request;
    const result = await runUntilCallerGivesUp(method, options, (signal) =>
      executeAction(method, params, sessionId, signal)
    );
    return { status: 200, response: { id: requestId, result } };
  } catch (error) {
    const status = errorStatus(error);
    return { status, response: { id: requestId, error: wireError(status, error) } };
  }
}

function wireError(status: number, error: unknown): IpcError {
  if (!(error instanceof IpcRequestError)) {
    return { code: status, message: unknownErrorMessage(error) };
  }
  return {
    code: status,
    message: error.message,
    ...(error.reason ? { reason: error.reason } : {})
  };
}

function parseEnvelope(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new IpcRequestError(
      400,
      `IPC request body is not valid JSON: ${unknownErrorMessage(error)}`
    );
  }
}

function errorStatus(error: unknown): number {
  if (error instanceof IpcRequestError) return error.status;
  if (error instanceof IpcActionAbortedError) return error.abortCause === "deadline" ? 504 : 499;
  return 500;
}

/**
 * Run one action under a signal that fires when the client disconnects or the
 * method's server deadline passes. The answer does not wait for an action the
 * caller gave up on; that action keeps its own outcome (logged when it
 * settles late) — it only starts no new mutation (`throwIfIpcActionAborted`).
 */
async function runUntilCallerGivesUp(
  method: string,
  options: IpcActionBodyOptions,
  run: (signal: AbortSignal) => Promise<unknown>
): Promise<unknown> {
  const controller = new AbortController();
  const giveUp = (cause: "client_disconnected" | "deadline"): void => {
    if (!controller.signal.aborted) controller.abort(new IpcActionAbortedError(method, cause));
  };
  const onDisconnect = (): void => giveUp("client_disconnected");
  if (options.signal?.aborted) onDisconnect();
  else options.signal?.addEventListener("abort", onDisconnect, { once: true });
  const deadlineMs = (options.deadlineMs ?? resolveIpcActionDeadlineMs)(method);
  const timer = setTimeout(() => giveUp("deadline"), deadlineMs);
  (timer as { unref?: () => void }).unref?.();

  let abandon!: () => void;
  const abandoned = new Promise<"abandoned">((resolve) => {
    abandon = () => resolve("abandoned");
  });
  if (controller.signal.aborted) abandon();
  else controller.signal.addEventListener("abort", abandon, { once: true });

  const action = run(controller.signal);
  try {
    const outcome = await Promise.race([action.then((value) => ({ value })), abandoned]);
    if (outcome === "abandoned") throw controller.signal.reason as IpcActionAbortedError;
    return outcome.value;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onDisconnect);
    if (controller.signal.aborted) reportLateSettle(method, action);
  }
}

/** An action that outlived its caller: its outcome only reaches the log. */
function reportLateSettle(method: string, action: Promise<unknown>): void {
  void action.then(
    () => console.warn("[ipc] %s completed after its caller gave up", method),
    (error: unknown) => {
      if (error instanceof IpcActionAbortedError) return;
      console.warn("[ipc] %s failed after its caller gave up:", method, error);
    }
  );
}

/**
 * Reads an action request's body, decoded once as UTF-8; null when it was refused
 * as too large (a 413 is already on its way) or the caller hung up.
 */
export function readIpcActionBody(
  req: IncomingMessage,
  res: ServerResponse
): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let byteLength = 0;
    let aborted = false;
    req.on("data", (chunk: Buffer) => {
      if (aborted) return;
      byteLength += chunk.length;
      if (byteLength > MAX_ACTION_PAYLOAD_SIZE) {
        // Reject cleanly with a 413 instead of silently dropping the socket, so
        // the client fails fast instead of hanging until its own timeout. The
        // rest of the upload is read and dropped for a while: closing a socket
        // that still has unread bytes resets it, and the reset discards the 413
        // the client has not read yet.
        aborted = true;
        chunks.length = 0;
        setTimeout(() => req.destroy(), OVERSIZE_DRAIN_MS).unref();
        answerJson(res, 413, { error: { code: 413, message: "Payload too large" } });
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      // Decode the whole body once: per-chunk toString() would split multi-byte
      // UTF-8 sequences (umlauts, emoji) at TCP chunk boundaries into mojibake.
      if (!aborted) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("close", () => resolve(null));
  });
}

/** Runs an action body that was already read and writes its answer. */
export async function answerIpcActionBody(
  res: ServerResponse,
  body: string,
  executeAction: IpcActionExecutor
): Promise<void> {
  // The caller hung up before its answer was written: abort the action.
  const disconnected = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) disconnected.abort();
  });
  try {
    const result = await executeIpcActionBody(body, executeAction, {
      signal: disconnected.signal
    });
    if (res.destroyed || res.writableEnded) return;
    const { error } = result.response;
    if (error) error.message = errorTextFor(res, error.message);
    answerJson(res, result.status, result.response);
  } catch (error) {
    console.error(`[ipc] action answer failed: ${unknownErrorMessage(error)}`);
    if (!res.destroyed && !res.writableEnded) answerJson(res, 500, { error: "Internal error" });
  }
}

export async function handleIpcActionRequest(
  req: IncomingMessage,
  res: ServerResponse,
  executeAction: IpcActionExecutor
): Promise<void> {
  const body = await readIpcActionBody(req, res);
  if (body !== null) await answerIpcActionBody(res, body, executeAction);
}

function extractRequestId(body: string): string {
  const match = body.match(/"id"\s*:\s*"([^"]+)"/);
  return match?.[1] ?? "unknown";
}
