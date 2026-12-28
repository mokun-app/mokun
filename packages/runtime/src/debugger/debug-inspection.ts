/** Reads a stopped program through the adapter: its stack, its values and why it stopped. */

import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type {
  DapBreakpointAnswer,
  DapCapabilities,
  DapStackFrame,
  DapStoppedEvent,
  DapVariable
} from "./dap-types.js";

/** @provenance design */
const REPORTED_FRAMES = 10;
/** @provenance design */
const REPORTED_VARIABLES = 40;
/** @provenance design */
const VALUE_MAX_CHARS = 400;

/** One question to the adapter. */
export type AskAdapter = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export function clipValue(text: string): string {
  return text.length > VALUE_MAX_CHARS ? `${text.slice(0, VALUE_MAX_CHARS)}…` : text;
}

export async function readStack(
  ask: AskAdapter,
  threadId: number | undefined
): Promise<DapStackFrame[]> {
  const { stackFrames = [] } = await ask<{ stackFrames?: DapStackFrame[] }>("stackTrace", {
    threadId,
    startFrame: 0,
    levels: REPORTED_FRAMES
  });
  return stackFrames;
}

/** The innermost scope of a frame: its arguments and local variables. */
export async function readLocals(
  ask: AskAdapter,
  frameId: number
): Promise<Record<string, string>> {
  const { scopes = [] } = await ask<{
    scopes?: Array<{ variablesReference: number; expensive?: boolean }>;
  }>("scopes", { frameId });
  const innermost = scopes.find((scope) => scope.expensive !== true);
  if (!innermost) return {};
  const { variables = [] } = await ask<{ variables?: DapVariable[] }>("variables", {
    variablesReference: innermost.variablesReference
  });
  // debugpy lists its groups ("special variables") as entries without a value.
  const valued = variables.filter(({ value }) => value !== "");
  const shown = valued
    .slice(0, REPORTED_VARIABLES)
    .map(({ name, value }) => [name, clipValue(value)]);
  if (valued.length > shown.length) shown.push(["…", `${valued.length - shown.length} more`]);
  return Object.fromEntries(shown) as Record<string, string>;
}

export async function readStopReason(
  ask: AskAdapter,
  stopped: DapStoppedEvent,
  capabilities: DapCapabilities
): Promise<string> {
  const { reason = "stopped", description, text, threadId } = stopped;
  const parts = [reason, text ?? description];
  if (reason === "exception" && capabilities.supportsExceptionInfoRequest) {
    try {
      const info = await ask<{ exceptionId?: string; description?: string }>("exceptionInfo", {
        threadId
      });
      parts.splice(1, 1, info.exceptionId, info.description);
    } catch (error) {
      noteSuppressedError("debug-inspection.exceptionInfo", error, "probe");
    }
  }
  return clipValue([...new Set(parts.filter(Boolean))].join(": "));
}

function shownPath(root: string, file: string): string {
  const relative = path.relative(root, file);
  return relative.startsWith("..") || path.isAbsolute(relative) ? file : relative;
}

/** `file:line` of a frame, relative inside the workspace; empty where no source is known. */
export function placeOfFrame(root: string, frame: DapStackFrame): string {
  const file = frame.source?.path;
  return file ? `${shownPath(root, file)}:${frame.line}` : "";
}

export function describeBreakpoint(
  root: string,
  wanted: { file: string; line: number },
  answer: DapBreakpointAnswer | undefined
): string {
  const name = `${shownPath(root, wanted.file)}:${answer?.line ?? wanted.line}`;
  if (answer?.verified) return name;
  return `${name} (not placed yet${answer?.message ? `: ${answer.message}` : ""})`;
}
