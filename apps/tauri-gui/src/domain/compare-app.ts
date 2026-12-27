/**
 * "Compare with the running app" (`compareMockupWithApp`): what the Canvas
 * does with the runtime's answer and with the addresses the user typed. The
 * runtime owns the comparison and the address policy; this decodes its answer
 * into one of four outcomes and words each difference in plain language. Mac
 * mirrors it in `ViewModels/CanvasCompareModel.swift`.
 */

import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "./is-record.js";

export const COMPARE_SUBJECTS = [
  "heading",
  "button",
  "input",
  "link",
  "text",
  "navigation",
  "header",
  "footer",
  "card",
  "page"
] as const;
export type CompareSubject = (typeof COMPARE_SUBJECTS)[number];

export const COMPARE_PROPERTIES = [
  "textColor",
  "backgroundColor",
  "borderColor",
  "accentColor",
  "font",
  "textSize",
  "textWeight",
  "verticalSpacing",
  "horizontalSpacing",
  "spacing",
  "spacingGrid",
  "cornerRadius"
] as const;
export type CompareProperty = (typeof COMPARE_PROPERTIES)[number];

/** One difference as the runtime lists it: what each side uses at a subject's property. */
export interface CompareDifference {
  subject: CompareSubject;
  property: CompareProperty;
  mockup: string;
  app: string;
}

/** What one comparison came to. */
export type CompareOutcome =
  | {
      kind: "compared";
      appUrl: string;
      /** Base64 PNG pictures, the mockup and the running app at the same size. */
      mockupPng: string;
      appPng: string;
      differences: CompareDifference[];
      /** Differences the runtime left out (over its cap). */
      omitted: number;
    }
  /** The address is not on this computer: the user confirms the host, then it is sent again. */
  | { kind: "needsConfirmation"; host: string }
  | { kind: "failed"; message: string };

const FAILED = (message?: string): CompareOutcome => ({
  kind: "failed",
  message: message ?? uiText("app.errors.requestFailed")
});

/** The differences this client has words for; the rest counts as omitted, as on Mac. */
function readDifferences(value: unknown): { read: CompareDifference[]; dropped: number } | null {
  if (!Array.isArray(value)) return null;
  const read = value.filter(
    (entry): entry is CompareDifference =>
      isRecord(entry) &&
      COMPARE_SUBJECTS.some((subject) => subject === entry.subject) &&
      COMPARE_PROPERTIES.some((property) => property === entry.property) &&
      typeof entry.mockup === "string" &&
      typeof entry.app === "string"
  );
  return { read, dropped: value.length - read.length };
}

/** The outcome an answer of `compareMockupWithApp` amounts to. */
export function readCompareOutcome(
  answer: { kind: "ok"; result: unknown } | { kind: string; message?: string }
): CompareOutcome {
  if (answer.kind !== "ok") return FAILED("message" in answer ? answer.message : undefined);
  const result = "result" in answer ? answer.result : null;
  if (!isRecord(result)) return FAILED();
  if (result.success !== true) {
    if (result.code === "compare_host_unconfirmed" && typeof result.host === "string") {
      return { kind: "needsConfirmation", host: result.host };
    }
    return FAILED(typeof result.error === "string" && result.error ? result.error : undefined);
  }
  const listed = readDifferences(result.differences);
  const { appUrl, mockupPngBase64, appPngBase64, omitted } = result;
  if (
    !listed ||
    typeof appUrl !== "string" ||
    typeof mockupPngBase64 !== "string" ||
    typeof appPngBase64 !== "string"
  ) {
    return FAILED();
  }
  return {
    kind: "compared",
    appUrl,
    mockupPng: mockupPngBase64,
    appPng: appPngBase64,
    differences: listed.read,
    omitted: (typeof omitted === "number" ? omitted : 0) + listed.dropped
  };
}

/**
 * The outcome of `browserPaneCompareBefore`: the compare answer's shape with the
 * earlier picture on the mockup side and the page now on the app side; its
 * failure codes get their own words.
 */
export function readCompareBeforeOutcome(
  answer: { kind: "ok"; result: unknown } | { kind: string; message?: string }
): CompareOutcome {
  const result = answer.kind === "ok" && "result" in answer ? answer.result : null;
  if (isRecord(result) && result.success !== true) {
    const key = BEFORE_FAILURES[typeof result.code === "string" ? result.code : ""];
    if (key) return FAILED(uiText(key));
  }
  return readCompareOutcome(answer);
}

const BEFORE_FAILURES: Readonly<
  Record<
    string,
    | "browser.beforeAfter.noBaseline"
    | "browser.beforeAfter.noPage"
    | "browser.beforeAfter.localOnly"
  >
> = {
  no_baseline: "browser.beforeAfter.noBaseline",
  no_page: "browser.beforeAfter.noPage",
  local_only: "browser.beforeAfter.localOnly"
};

/**
 * One difference in plain words: "Button: background color differs (mockup #… · app #…)";
 * `side` "before" words the two sides as before / now.
 */
export function differenceLine(
  difference: CompareDifference,
  side: "mockup" | "before" = "mockup"
): string {
  return uiText(side === "before" ? "canvasCompare.lineBefore" : "canvasCompare.line", {
    subject: uiText(`canvasCompare.subject.${difference.subject}`),
    property: uiText(`canvasCompare.property.${difference.property}`),
    mockup: difference.mockup,
    app: difference.app
  });
}

/**
 * Most addresses remembered per workspace.
 * @provenance cap
 */
export const MAX_REMEMBERED_ADDRESSES = 5;

/** The addresses with `address` first and any earlier copy of it dropped; blank addresses are not remembered. */
export function rememberAddress(list: readonly string[], address: string): string[] {
  const trimmed = address.trim();
  if (!trimmed) return [...list];
  return [trimmed, ...list.filter((entry) => entry !== trimmed)].slice(0, MAX_REMEMBERED_ADDRESSES);
}
