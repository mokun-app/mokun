/**
 * Words why a folder trigger cannot work right now, from the facts beside the
 * sentence on `triggerDiagnostics` (`code`, `subject`, `detail`), in any
 * catalog language.
 */

import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { resolveDisplayLocale } from "../../utils/display-locale.js";
import { diagnosticText } from "./diagnostic-text.js";
import type { FolderPathProblem } from "./folder-scope.js";

export type TriggerProblemCode =
  "folder_missing" | "folder_unwatchable" | "watch_stopped" | `folder_${FolderPathProblem}`;

export interface TriggerProblem {
  code: TriggerProblemCode;
  /** The folder the trigger watches. */
  subject: string;
  /** What the operating system said, for `folder_unwatchable`. */
  detail?: string;
}

function problemPhrase({ code, subject: folder, detail = "" }: TriggerProblem) {
  if (code === "folder_unwatchable") {
    return phrase("trigger.error.folder_unwatchable", { folder, detail });
  }
  if (code === "watch_stopped") return phrase("trigger.error.watch_stopped", { folder });
  const reason = phrase(`grant.error.${code as `folder_${FolderPathProblem}`}`);
  return phrase("trigger.error.folder_refused", { folder, reason });
}

export function triggerProblemText(problem: TriggerProblem, locale?: unknown): string {
  if (problem.code === "folder_missing") {
    return diagnosticText("folder_missing", problem.subject, locale).text;
  }
  const words = problemPhrase(problem);
  return renderStepPhrase(resolveDisplayLocale(locale), words) ?? renderBasePhrase(words);
}
