/**
 * Why the native shell could not join the runtime of a folder. `connect_runtime`
 * rejects with a text that starts with one of these codes (`runtime_attach.rs`);
 * the code alone decides, the text after it is for logs.
 */

export type RuntimeFailureCode = "protocol_mismatch" | "sandbox_floor" | "unreachable";

const CODES: readonly RuntimeFailureCode[] = ["protocol_mismatch", "sandbox_floor", "unreachable"];

export function runtimeFailureCode(message: string): RuntimeFailureCode | null {
  return CODES.find((code) => message.startsWith(`runtime_${code}:`)) ?? null;
}

/** `stop_runtime` refuses a runtime that still holds work (`runtime_lifecycle.rs`). */
export function isRuntimeWorking(message: string): boolean {
  return message.startsWith("runtime_working:");
}
