import { uiText } from "../i18n/ui-text.js";

/** Unknown → readable message for catch clauses (mirrors the runtime's `unknownErrorMessage`). */
export function unknownErrorMessage(
  error: unknown,
  fallback: string = uiText("app.domain.unknownError")
): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error == null) return fallback;
  try {
    const text = String(error);
    return text && text !== "[object Object]" ? text : fallback;
  } catch {
    return fallback;
  }
}

/** `error` itself when it is an Error, else an Error carrying its text. */
export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
