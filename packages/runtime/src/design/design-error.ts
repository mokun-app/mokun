/**
 * The failure shape of the Design tab's IPC methods: a stable `code` clients
 * branch on, and `error` in the caller's UI language. The text is a display
 * phrase of the status catalog (`design.error.*`); the IPC server renders it
 * for the `X-Mokun-Ui-Locale` of the request (`ipc/localized-state.ts`) and
 * removes `displayPhrases` from the wire, so the base language keeps the
 * English text below byte for byte.
 */

import { phrase, renderBasePhrase } from "../agent/presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../agent/presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";

type DesignErrorKey = Extract<StepProseKey, `design.error.${string}`>;

/** Stable failure codes of the design methods (`design.error.<code>` in the catalog). */
export type DesignErrorCode = DesignErrorKey extends `design.error.${infer Code}` ? Code : never;

/** Data a failure phrase shows as it is (`{detail}`, `{count}`), in every language. */
export type DesignErrorArgs = Record<string, string | number>;

export interface DesignFailure {
  success: false;
  code: DesignErrorCode;
  /** Base-language text; the IPC server swaps in the caller's language. */
  error: string;
  displayPhrases: { error: DisplayPhrase };
}

/**
 * A failed design method result; `extra` carries the method's own empty
 * fields (`jpeg: null`), `args` the data the phrase names.
 */
export function designFailure<Extra extends object = Record<never, never>>(
  code: DesignErrorCode,
  extra?: Extra,
  args?: DesignErrorArgs
): DesignFailure & Extra {
  const error = phrase(`design.error.${code}`, args);
  return {
    ...(extra as Extra),
    success: false,
    code,
    error: renderBasePhrase(error),
    displayPhrases: { error }
  };
}

/**
 * A refusal a design module returns before any IPC method exists around it:
 * the base-language text for callers that only read `error`, and the code and
 * data a method turns into a `designFailure` for the client.
 */
export interface DesignRefusal {
  ok: false;
  error: string;
  code: DesignErrorCode;
  args?: DesignErrorArgs;
}

export function refuse(code: DesignErrorCode, args?: DesignErrorArgs): DesignRefusal {
  return {
    ok: false,
    error: renderBasePhrase(phrase(`design.error.${code}`, args)),
    code,
    ...(args ? { args } : {})
  };
}

/** A refusal thrown from deep inside a reader and caught where the module answers. */
export class DesignRefusalError extends Error {
  constructor(readonly refusal: DesignRefusal) {
    super(refusal.error);
  }
}

/** A module's refusal as the failure of the method that returned it. */
export function refusalFailure<Extra extends object = Record<never, never>>(
  refusal: DesignRefusal,
  extra?: Extra
): DesignFailure & Extra {
  return designFailure(refusal.code, extra, refusal.args);
}

/** What a host dependency of a design method returns; a code makes the failure typed. */
export interface DesignDepsResult {
  success: boolean;
  error?: string;
  code?: DesignErrorCode;
  args?: DesignErrorArgs;
}

/** A refusing `deps` result that carries a code as a typed failure; any other result as it is. */
export function typedFailure<Result extends DesignDepsResult>(
  result: Result
): Result | DesignFailure {
  return result.success || !result.code
    ? result
    : designFailure(result.code, undefined, result.args);
}
