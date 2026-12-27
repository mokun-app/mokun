/**
 * The finished title, summary and icon of a failure notice, as args a client
 * shows as they are. The title is the runtime's own: the copy phrase of a
 * provider error, else the part of the catalog text before the error.
 * The split bounds are `contracts/run-presentation.json`, shared with the
 * clients that still split the live notice.
 */

import type {
  FailureIcon,
  FailureViewArgs,
  NoticeArgs,
  NoticePhraseArgs
} from "../../contracts/notice-types.js";
import type { ProviderFailureKind } from "../../contracts/provider-failure.js";
import { extractProviderErrorFields } from "../../provider/provider-error-fields.js";
import { trimEnds } from "../../utils/char-trim.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  BASE_DISPLAY_LOCALE,
  isDisplayLocale,
  type DisplayLocale
} from "../../utils/display-locale.js";
import { graphemeClusters } from "../../utils/text-segmentation.js";
import { isRecord } from "../../utils/unknown-record.js";
import type {
  NoticeCatalog,
  NoticeRenderArgs
} from "../../display-catalog/notice-catalog-types.js";
import { NOTICE_CATALOGS } from "../../display-catalog/notices.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import type { WireMessageLocalizer } from "../../display-catalog/wire-localizer-types.js";

/** Title bounds in Latin-letter units: shorter is an interjection, longer a sentence that stays the summary. @provenance contract */
export const MIN_NOTICE_TITLE_WIDTH = 4;
/** @provenance contract */
export const MAX_NOTICE_TITLE_WIDTH = 48;
/** Graphemes of error text kept in a summary; catalog copy is never cut. @provenance design */
const MAX_ERROR_SUMMARY = 150;

/** Width in Latin-letter units: ideographs, kana, hangul and full-width forms count two. */
export function noticeDisplayWidth(text: string): number {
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

/** `Title: detail`, with `: ` or the full-width colon of Chinese and Japanese. */
export function splitNoticeTitle(text: string): { title: string; detail: string } | undefined {
  if (looksLikeJson(text)) return undefined;
  const positions = [text.indexOf(": "), text.indexOf("：")].filter((index) => index >= 0);
  if (positions.length === 0) return undefined;
  const at = Math.min(...positions);
  const title = text.slice(0, at).trim();
  const detail = text.slice(at + (text[at] === "：" ? 1 : 2)).trim();
  const width = noticeDisplayWidth(title);
  if (width < MIN_NOTICE_TITLE_WIDTH || width > MAX_NOTICE_TITLE_WIDTH) return undefined;
  if (title.includes("://") || title.includes("\n") || !detail) return undefined;
  return { title, detail };
}

/** Error text as one short line: a JSON body gives its message or is dropped. */
function errorSummary(text: string): string | undefined {
  let value = text.replace(/\s+/g, " ").trim();
  if (looksLikeJson(value)) {
    value =
      extractProviderErrorFields(value).message ??
      trimEnds(value.slice(0, value.indexOf("{")), ";:", true);
  }
  if (!value || looksLikeJson(value)) return undefined;
  const cells = graphemeClusters(value);
  if (cells.length <= MAX_ERROR_SUMMARY) return value;
  return `${cells
    .slice(0, MAX_ERROR_SUMMARY - 1)
    .join("")
    .trimEnd()}…`;
}

const FAILURE_ICONS: Partial<Record<ProviderFailureKind, FailureIcon>> = {
  model_unloaded: "unloaded",
  provider_unreachable: "offline",
  stream_stalled: "offline",
  malformed_sse: "offline"
};

/** The arg of each other failure notice kind that holds the error text. */
const ERROR_ARG = {
  start_failed: "detail",
  compaction_failed: "error",
  mcp_prompt_failed: "error"
} as const;

type FailureNoticeKind = "run_failed" | keyof typeof ERROR_ARG;

export function isFailureNoticeKind(kind: unknown): kind is FailureNoticeKind {
  return kind === "run_failed" || (typeof kind === "string" && Object.hasOwn(ERROR_ARG, kind));
}

interface Heading {
  title: string | undefined;
  summary: string | undefined;
}

function bare(text: string): string {
  return text
    .trim()
    .replace(/^\[(.*)\]$/s, "$1")
    .replace(/^Error:\s*/i, "");
}

/** A text without a structured title: split by the contract, else all summary. */
function splitHeading(text: string): Heading {
  const body = bare(text);
  const split = splitNoticeTitle(body);
  return split
    ? { title: split.title, summary: errorSummary(split.detail) }
    : { title: undefined, summary: errorSummary(body) };
}

/** A provider error: title and detail are the two phrases of its copy. */
function runFailedHeading(locale: DisplayLocale, args: NoticeRenderArgs): Heading | undefined {
  const { copy, detail } = args;
  if (isRecord(copy) && copy.key === "error.notice" && isRecord(copy.args)) {
    const title = renderStepPhrase(locale, copy.args.title);
    const summary = renderStepPhrase(locale, copy.args.detail);
    if (title !== undefined && summary !== undefined) return { title, summary };
  }
  return typeof detail === "string" ? splitHeading(detail) : undefined;
}

/**
 * The other kinds: the title is what the catalog says before the error, read
 * from a rendering with a stand-in, so error text never becomes a title.
 */
function templateHeading(
  catalog: NoticeCatalog,
  kind: keyof typeof ERROR_ARG,
  args: NoticeRenderArgs
): Heading | undefined {
  const error = args[ERROR_ARG[kind]];
  if (typeof error !== "string") return undefined;
  const template = catalog[kind]({ ...args, [ERROR_ARG[kind]]: "x" });
  if (template === undefined) return undefined;
  const split = splitNoticeTitle(bare(template));
  if (split) return { title: split.title, summary: errorSummary(error) };
  const full = catalog[kind](args);
  return full === undefined ? undefined : { title: undefined, summary: errorSummary(bare(full)) };
}

/** The view args of a failure notice in `locale`; undefined for other kinds and unreadable args. */
function failureViewArgs(
  locale: DisplayLocale,
  kind: unknown,
  args: NoticeRenderArgs
): FailureViewArgs | undefined {
  if (!isFailureNoticeKind(kind)) return undefined;
  const heading =
    kind === "run_failed"
      ? runFailedHeading(locale, args)
      : templateHeading(NOTICE_CATALOGS[locale], kind, args);
  if (!heading) return undefined;
  const icon =
    typeof args.errorKind === "string"
      ? FAILURE_ICONS[args.errorKind as ProviderFailureKind]
      : undefined;
  return {
    title: heading.title ?? renderStepPhrase(locale, phrase("error.title.response_failed"))!,
    ...(heading.summary ? { summary: heading.summary } : {}),
    icon: icon ?? "alert"
  };
}

/** Scalar args plus, for a failure notice, its title, summary and icon in `locale`; else `scalars` itself. */
export function withFailureView(
  locale: DisplayLocale,
  kind: unknown,
  scalars: NoticeArgs,
  phrases: NoticePhraseArgs = {}
): NoticeArgs {
  const view = failureViewArgs(locale, kind, { ...scalars, ...phrases });
  if (!view) return scalars;
  const rest = { ...scalars };
  delete rest.summary;
  return { ...rest, ...(view as NoticeArgs) };
}

function storedArgs(message: { noticeArgs?: unknown; noticePhrases?: unknown }): {
  scalars: NoticeArgs;
  phrases: NoticePhraseArgs;
} {
  return {
    scalars: isRecord(message.noticeArgs) ? (message.noticeArgs as NoticeArgs) : {},
    phrases: isRecord(message.noticePhrases) ? (message.noticePhrases as NoticePhraseArgs) : {}
  };
}

/** A wire failure notice's view args in the connection's language. */
export const localizeFailureView: WireMessageLocalizer = (message, locale) => {
  if (locale === BASE_DISPLAY_LOCALE || !isDisplayLocale(locale)) return message;
  const { scalars, phrases } = storedArgs(message);
  const args = withFailureView(locale, message.noticeKind, scalars, phrases);
  return args === scalars ? message : { ...message, noticeArgs: args };
};

/** Failure notices stored without view args get them, in the base language. */
export function backfillFailureViews(messages: StoreMessage[]): StoreMessage[] {
  let next: StoreMessage[] | undefined;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (message.noticeArgs?.title !== undefined) continue;
    const { scalars, phrases } = storedArgs(message);
    const args = withFailureView(BASE_DISPLAY_LOCALE, message.noticeKind, scalars, phrases);
    if (args === scalars) continue;
    next ??= [...messages];
    next[i] = { ...message, noticeArgs: args };
  }
  return next ?? messages;
}
