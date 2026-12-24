/**
 * What a design-system import could not carry over, as a typed note: a stable
 * `code` clients branch on, the `args` its phrase names, and `text` in the
 * caller's UI language. The text is a display phrase of the status catalog
 * (`design.warning.*`, the sibling of `design.error.*` in `design-error.ts`);
 * the IPC server renders it for the request's `X-Mokun-Ui-Locale` through
 * `displayPhrases.warnings` (`ipc/localized-state.ts`), so the base language
 * keeps the English sentence the system's README tells the model.
 */

import { phrase, renderBasePhrase } from "../agent/presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../agent/presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { DesignErrorArgs } from "./design-error.js";

type DesignWarningKey = Extract<StepProseKey, `design.warning.${string}`>;

/** Stable codes of an import's notes (`design.warning.<code>` in the catalog). */
export type DesignWarningCode = DesignWarningKey extends `design.warning.${infer Code}`
  ? Code
  : never;

export interface DesignWarning {
  code: DesignWarningCode;
  /** Data the phrase shows as it is (`{count}`, `{detail}`), in every language. */
  args?: DesignErrorArgs;
  /** Base-language text; the IPC server swaps in the caller's language. */
  text: string;
}

const warningPhrase = (code: DesignWarningCode, args?: DesignErrorArgs): DisplayPhrase =>
  phrase(`design.warning.${code}`, args);

export function designWarning(code: DesignWarningCode, args?: DesignErrorArgs): DesignWarning {
  return {
    code,
    ...(args ? { args } : {}),
    text: renderBasePhrase(warningPhrase(code, args))
  };
}

/** The result fields that carry notes: the list, and the phrases the server localizes its texts from. */
export interface WarningsResult {
  warnings?: DesignWarning[];
  displayPhrases?: { warnings: DisplayPhrase[] };
}

export function warningsResult(warnings: readonly DesignWarning[] | undefined): WarningsResult {
  if (!warnings || warnings.length === 0) return {};
  return {
    warnings: [...warnings],
    displayPhrases: {
      warnings: warnings.map((warning) => warningPhrase(warning.code, warning.args))
    }
  };
}
