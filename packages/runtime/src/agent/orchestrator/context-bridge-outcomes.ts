/**
 * What happened after each message of the user. Their words alone read like a
 * report: "add an option" looks the same whether the option was added, turned
 * out to exist, or was taken back, and a correction looks like a mistake made.
 */
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { extractWritePathsFromArgs, resolveObservedWritePaths } from "../../tools/tool-effects.js";
import { parseShellEffects } from "../../tools/shell/shell-effects.js";

/** Files named behind one message; the rest is counted. @provenance cap */
const MAX_OUTCOME_FILES = 3;

export interface UserWords {
  words: string;
  /** Tool calls up to the user's next message. */
  calls: number;
  changed: Set<string>;
}

/** Adds the files one successful call changed to the message it worked for. */
export function noteCallOutcome(
  message: UserWords | undefined,
  call: { name?: string; arguments?: string } | undefined,
  resultText: string,
  failed: boolean
): void {
  if (!message) return;
  message.calls += 1;
  const shell = parseShellEffects(resultText);
  for (const file of [...(shell?.touched ?? []), ...(shell?.deleted ?? [])]) {
    message.changed.add(file);
  }
  if (failed || !call?.name) return;
  const argumentsJson = call.arguments ?? "{}";
  for (const file of [
    ...extractWritePathsFromArgs(call.name, parseNormalizedToolArguments(argumentsJson)),
    ...resolveObservedWritePaths({
      toolName: call.name,
      argumentsJson,
      resultContent: resultText
    })
  ]) {
    message.changed.add(file);
  }
}

/** The user's words, followed by what the work after them changed on disk. */
export function wordsWithOutcome({ words, calls, changed }: UserWords): string {
  if (calls === 0) return words;
  const files = [...changed];
  if (files.length === 0) return `${words} [then: no file change recorded]`;
  const rest = files.length - MAX_OUTCOME_FILES;
  const named = files.slice(0, MAX_OUTCOME_FILES).join(", ");
  return `${words} [then changed: ${named}${rest > 0 ? ` and ${rest} more` : ""}]`;
}
