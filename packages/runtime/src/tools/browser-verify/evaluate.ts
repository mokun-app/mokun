import { asScalarString } from "../../utils/unknown-record.js";
import type { BrowserVerifyEvaluate, BrowserVerifyEvaluateResult } from "./types.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

/** Minimal page surface used by verify helpers — avoids a hard playwright import. */
export type BrowserVerifyPage = {
  evaluate: (fn: unknown, arg?: unknown) => Promise<unknown>;
  waitForTimeout: (ms: number) => Promise<void>;
  click: (selector: string, options: { timeout: number; force?: boolean }) => Promise<void>;
  fill?: (
    selector: string,
    value: string,
    options: { timeout: number; clear?: boolean }
  ) => Promise<void>;
  keyboard: {
    down: (key: string) => Promise<void>;
    up: (key: string) => Promise<void>;
    press: (key: string) => Promise<void>;
  };
  screenshot?: (options: { path: string; fullPage: boolean }) => Promise<unknown>;
  accessibility?: {
    snapshot: (options?: { interestingOnly?: boolean }) => Promise<unknown>;
  };
};

/** Page-side callback: serialized into the browser, so it may not reference imports. A throw
 *  rejects `page.evaluate` and the host formats it. */
const evaluateExpressionInPage = async (expr: string): Promise<unknown> => {
  // Expressions run in the page context against the user's app under test.
  // Await thenables so timed checks (state progress, rAF) can return Promises.
  const result: unknown = (0, eval)(expr);
  return await result;
};

function falsyValueLabel(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "string") return "an empty string";
  return asScalarString(value, "null");
}

export async function runEvaluateItems(
  page: BrowserVerifyPage,
  items: BrowserVerifyEvaluate[] | undefined
): Promise<BrowserVerifyEvaluateResult[]> {
  const evaluateResults: BrowserVerifyEvaluateResult[] = [];
  for (const item of items ?? []) {
    const expression = item.expression.trim();
    if (!expression) continue;
    const label = item.label ? { label: item.label } : {};
    try {
      const value = await page.evaluate(evaluateExpressionInPage, expression);
      evaluateResults.push({
        expression,
        ...label,
        success: Boolean(value),
        value,
        // A check must be truthy; say what it returned so `undefined` (a name the page lacks)
        // reads differently from a real `false`, `0` or empty string.
        ...(value
          ? {}
          : { error: `returned ${falsyValueLabel(value)}, and a check must be truthy` })
      });
    } catch (error) {
      evaluateResults.push({
        expression,
        ...label,
        success: false,
        error: unknownErrorMessage(error)
      });
    }
  }
  return evaluateResults;
}
