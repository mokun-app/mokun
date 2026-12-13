import type {
  BrowserVerifyClickResult,
  BrowserVerifyEvaluateResult,
  BrowserVerifyFillResult,
  BrowserVerifyKeyboardResult
} from "./types.js";

export interface VerifyFailureInputs {
  postInteractionConsole: boolean;
  console: boolean;
  evaluate: BrowserVerifyEvaluateResult[];
  click: BrowserVerifyClickResult[];
  fill: BrowserVerifyFillResult[];
  keyboard: BrowserVerifyKeyboardResult[];
  postEvaluate: BrowserVerifyEvaluateResult[];
}

type Row = { success: boolean; error?: string };

function firstFailure<T extends Row>(
  rows: T[],
  kind: string,
  name: (row: T) => string
): string | undefined {
  const index = rows.findIndex((row) => !row.success);
  if (index < 0) return undefined;
  const row = rows[index]!;
  const reason = row.error ? `: ${row.error.split("\n")[0]}` : "";
  return `${kind} ${index + 1} (${name(row)}) failed${reason}`;
}

/** The first failed outcome, named by its kind, position and target; undefined when nothing failed. */
export function describeVerifyFailure(inputs: VerifyFailureInputs): string | undefined {
  if (inputs.postInteractionConsole) return "Console errors detected after interaction.";
  if (inputs.console) return "Console errors detected.";
  const evalName = (row: BrowserVerifyEvaluateResult) => row.label ?? row.expression.slice(0, 60);
  return (
    firstFailure(inputs.evaluate, "evaluate", evalName) ??
    firstFailure(inputs.click, "click", (row) => row.selector) ??
    firstFailure(inputs.fill, "fill", (row) => row.selector) ??
    firstFailure(inputs.keyboard, "keyboard", (row) => row.key) ??
    firstFailure(inputs.postEvaluate, "post_click_evaluate", evalName)
  );
}

/** Marks the checks that ran after the interactions, so a merged result list still tells them apart. */
export function markPostClick(
  results: BrowserVerifyEvaluateResult[]
): BrowserVerifyEvaluateResult[] {
  return results.map((row) => ({ ...row, phase: "post_click" as const }));
}
