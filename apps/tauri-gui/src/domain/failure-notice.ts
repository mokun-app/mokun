/**
 * Title and detail of a failed run, as the Mac shows it (`SystemMessageRow.swift`
 * `failureNoticePresentation`). The runtime wrote the notice as `Title: detail`
 * in the UI language, so the title is taken as is; the provider failure kind
 * (`generationFailureKind`, or `noticeArgs.errorKind` on a system row) only
 * selects the class copy of a notice that does not split.
 */

import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "./is-record.js";

export interface FailureNotice {
  title: string;
  detail: string | null;
}

/** Title bounds in Latin-letter units: shorter is an interjection, longer a sentence that stays the detail. */
/** @provenance design */
const MIN_TITLE_WIDTH = 4;
/** @provenance design */
const MAX_TITLE_WIDTH = 48;
/** @provenance design */
const MAX_DETAIL_WIDTH = 150;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Width in Latin-letter units: ideographs, kana, hangul and full-width forms count two. */
function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const wide =
      /\p{Ideographic}/u.test(char) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xff01 && code <= 0xff60);
    width += wide ? 2 : 1;
  }
  return width;
}

function looksLikeJson(text: string): boolean {
  return text.includes("{") && (text.includes('"') || text.includes("'"));
}

/** `Title: detail`, with the colon of the display language (`: ` or the full-width `：`). */
function splitTitle(text: string): { title: string; detail: string } | null {
  if (looksLikeJson(text)) return null;
  const positions = [text.indexOf(": "), text.indexOf("：")].filter((index) => index >= 0);
  if (positions.length === 0) return null;
  const at = Math.min(...positions);
  const title = text.slice(0, at).trim();
  const detail = text.slice(at + (text[at] === "：" ? 1 : 2)).trim();
  const width = displayWidth(title);
  if (width < MIN_TITLE_WIDTH || width > MAX_TITLE_WIDTH) return null;
  if (title.includes("://") || title.includes("\n") || detail.length === 0) return null;
  return { title, detail };
}

function quotedJsonField(text: string, key: string): string | null {
  const match = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`).exec(text);
  return match?.[1] ?? null;
}

const TRIM_EDGES = /^[\s;.]+|[\s;.]+$/g;

/** One readable line: no request dump, no raw JSON body, no HTTP prefix; `capped` shortens provider text of unknown length. */
function conciseDetail(text: string, capped = true): string | null {
  let value = text
    .replace(/Request:\s*.*$/s, "")
    .replace(/\s+/g, " ")
    .replace(TRIM_EDGES, "");
  if (looksLikeJson(value)) {
    const extracted = quotedJsonField(value, "message");
    if (extracted !== null) value = extracted;
    else if (value.includes("{"))
      value = value.slice(0, value.indexOf("{")).replace(/^[\s;:]+|[\s;:]+$/g, "");
  }
  value = value
    .replace(/^Provider request failed with\s*\d{3}\s*:?\s*/i, "")
    .replace(/^HTTP\s+\d{3}\s*:?\s*/i, "")
    .replace(/\s+/g, " ")
    .replace(TRIM_EDGES, "");
  if (value.length === 0 || looksLikeJson(value) || value.startsWith("{")) return null;
  const cells = Array.from(graphemes.segment(value), (part) => part.segment);
  if (capped && cells.length > MAX_DETAIL_WIDTH) {
    return `${cells
      .slice(0, MAX_DETAIL_WIDTH - 3)
      .join("")
      .trimEnd()}...`;
  }
  return value;
}

function classCopy(errorKind: string | null): FailureNotice | null {
  switch (errorKind) {
    case "model_unloaded":
      return {
        title: uiText("app.domain.generation.status.failure.modelUnloaded.title"),
        detail: uiText("app.domain.generation.status.failure.modelUnloaded.detail")
      };
    case "quota_exhausted":
      return {
        title: uiText("app.domain.generation.status.failure.outOfCredits.title"),
        detail: uiText("app.domain.generation.status.failure.outOfCredits.detail")
      };
    case "rate_limited":
      return {
        title: uiText("app.domain.generation.status.failure.rateLimited.title"),
        detail: uiText("app.domain.generation.status.failure.rateLimited.detail")
      };
    default:
      return null;
  }
}

/**
 * `wording: "whole"` keeps a runtime-worded detail uncut (still cleaned of request dumps and raw JSON): a
 * notice that names a remedy carries copy the runtime wrote for it (the closing advice), where provider
 * text is shortened.
 */
export function failureNoticePresentation(
  text: string,
  errorKind: string | null,
  wording: "whole" | "concise" = "concise"
): FailureNotice {
  const body = text
    .trim()
    .replace(/^\[(.*)\]$/s, "$1")
    .replace(/^Error:\s*/i, "");
  const split = splitTitle(body);
  if (split) {
    return {
      title: split.title,
      detail: conciseDetail(split.detail, wording === "concise") ?? split.detail
    };
  }
  return (
    classCopy(errorKind) ?? {
      title: uiText("app.domain.generation.status.failed"),
      detail: conciseDetail(body, wording === "concise")
    }
  );
}

/** `NoticeKind` values (runtime `notice-types.ts`) that report a failure. */
const FAILURE_NOTICE_KINDS: ReadonlySet<string> = new Set([
  "run_failed",
  "start_failed",
  "mcp_prompt_failed",
  "compaction_failed"
]);

/** The failure copy of a system row, or null when the row is not a failure notice. */
export function systemFailureNotice(message: {
  role: string;
  text: string;
  noticeKind?: unknown;
  noticeArgs?: unknown;
}): FailureNotice | null {
  if (message.role !== "system") return null;
  if (typeof message.noticeKind !== "string" || !FAILURE_NOTICE_KINDS.has(message.noticeKind)) {
    return null;
  }
  const errorKind = isRecord(message.noticeArgs) ? message.noticeArgs["errorKind"] : undefined;
  return failureNoticePresentation(
    message.text,
    typeof errorKind === "string" ? errorKind : null,
    systemFailureRemedy(message) === null ? "concise" : "whole"
  );
}

/** Where the runtime says a provider failure is fixed (`remedy` of a failure notice or a refused send). */
export type ProviderRemedy = "open_providers" | "pick_model";

/** An unknown value is no remedy, so a newer runtime never shows a dead button. */
export function readProviderRemedy(value: unknown): ProviderRemedy | null {
  return value === "open_providers" || value === "pick_model" ? value : null;
}

/** The remedy of a failure notice row; none for other rows and for notices stored before the field existed. */
export function systemFailureRemedy(message: {
  role: string;
  noticeKind?: unknown;
  noticeArgs?: unknown;
}): ProviderRemedy | null {
  if (message.role !== "system") return null;
  if (typeof message.noticeKind !== "string" || !FAILURE_NOTICE_KINDS.has(message.noticeKind)) {
    return null;
  }
  return isRecord(message.noticeArgs) ? readProviderRemedy(message.noticeArgs["remedy"]) : null;
}
