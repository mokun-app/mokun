/** How `RuntimeClient` reads what a runtime, or the shell in front of it, sent. */

import {
  classifyExecuteResult,
  type ExecuteOutcome,
  type IpcResponse,
  type RuntimeStreamEvent
} from "@mokun/runtime/ipc/browser";
import { runtimeFailureCode } from "../../domain/runtime-failure.js";

export function isSnapshotShape(event: RuntimeStreamEvent): boolean {
  if (event.kind !== "state" || typeof event.data !== "object" || event.data === null) {
    return false;
  }
  const runtimeInstanceId = (event.data as Record<string, unknown>).runtimeInstanceId;
  return typeof runtimeInstanceId === "string" && runtimeInstanceId.length > 0;
}

export function isIncompatible(message: string): boolean {
  return (
    runtimeFailureCode(message) === "protocol_mismatch" ||
    message.toLowerCase().includes("protocol mismatch") ||
    message.includes("build mismatch")
  );
}

/** The refusal of a runtime that is shutting down, under the request's own id. */
export function refusedAsEnding(response: IpcResponse | null, id: string): ExecuteOutcome | null {
  if (response?.error?.reason !== "runtime_ending") return null;
  return classifyExecuteResult({ ...response, id });
}
