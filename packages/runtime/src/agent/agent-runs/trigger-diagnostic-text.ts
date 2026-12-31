/**
 * Words why a folder or pull request trigger cannot work right now, from the facts beside the
 * sentence on `triggerDiagnostics` (`code`, `subject`, `detail`), in any
 * catalog language.
 */

import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { resolveDisplayLocale } from "../../utils/display-locale.js";
import { diagnosticText } from "./diagnostic-text.js";
import type { FolderPathProblem } from "./folder-scope.js";

type PullRequestProblemCode = "pull_request_unreachable" | "pull_request_no_project";

export type TriggerProblemCode =
  | "folder_missing"
  | "folder_unwatchable"
  | "watch_stopped"
  | `folder_${FolderPathProblem}`
  | PullRequestProblemCode;

export interface TriggerProblem {
  code: TriggerProblemCode;
  /** The folder the trigger watches. */
  subject?: string;
  /** What the operating system said (`folder_unwatchable`), or `gh` (`pull_request_unreachable`). */
  detail?: string;
}

function problemPhrase({ code, subject: folder = "", detail = "" }: TriggerProblem) {
  if (code === "folder_unwatchable") {
    return phrase("trigger.error.folder_unwatchable", { folder, detail });
  }
  if (code === "pull_request_unreachable" || code === "pull_request_no_project") {
    return phrase(`trigger.error.${code}`, { detail });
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
