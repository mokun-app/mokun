/**
 * Notice texts of the display catalog
 * (`contracts/ui-locale.json`): one table per catalog language, typed complete
 * over every `NoticeKind`. The store writes the base text (`renderNoticeText`);
 * the wire shows each connection its own language (`localizeNoticeMessage`,
 * registered in `WIRE_LOCALIZERS`). Model-facing text never reads this table.
 */

import { isRecord } from "../../../utils/unknown-record.js";
import type { NoticeArgs, NoticeKind, NoticePhraseArgs } from "../../store/agent-store-types.js";
import {
  BASE_DISPLAY_LOCALE,
  isDisplayLocale,
  type DisplayLocale
} from "../../../utils/display-locale.js";
import type { WireMessageLocalizer } from "../localize-wire.js";
import type { NoticeCatalog, NoticeRenderArgs } from "./notice-catalog-types.js";
import { NOTICES_DE } from "./notices-de.js";
import { NOTICES_EN } from "./notices-en.js";
import { NOTICES_ES } from "./notices-es.js";
import { NOTICES_FR } from "./notices-fr.js";
import { NOTICES_JA } from "./notices-ja.js";
import { NOTICES_ZH_HANS } from "./notices-zh-hans.js";

export const NOTICE_CATALOGS: { readonly [L in DisplayLocale]: NoticeCatalog } = {
  en: NOTICES_EN,
  de: NOTICES_DE,
  es: NOTICES_ES,
  fr: NOTICES_FR,
  "zh-Hans": NOTICES_ZH_HANS,
  ja: NOTICES_JA
};

/**
 * A notice's args split for storage: scalars go to `noticeArgs` (the wire
 * shape every client decodes), phrases to `noticePhrases`.
 */
export function splitNoticeArgs(args: NoticeRenderArgs): {
  scalars: NoticeArgs;
  phrases: NoticePhraseArgs;
} {
  const scalars: NoticeArgs = {};
  const phrases: NoticePhraseArgs = {};
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === "object") phrases[key] = value;
    else scalars[key] = value;
  }
  return { scalars, phrases };
}

/** A notice's text in `locale`, or undefined when its args lack what the text needs. */
export function renderNoticeText(
  locale: DisplayLocale,
  kind: NoticeKind,
  args: NoticeRenderArgs
): string | undefined {
  return NOTICE_CATALOGS[locale][kind](args);
}

function isNoticeKind(value: unknown): value is NoticeKind {
  return typeof value === "string" && Object.hasOwn(NOTICES_EN, value);
}

/**
 * A wire notice in the connection's language. A notice whose args cannot
 * render it (stored before its args carried the text) keeps its stored text.
 */
export const localizeNoticeMessage: WireMessageLocalizer = (message, locale) => {
  if (locale === BASE_DISPLAY_LOCALE || !isDisplayLocale(locale)) return message;
  if (!isNoticeKind(message.noticeKind)) return message;
  const args = {
    ...(isRecord(message.noticeArgs) ? (message.noticeArgs as NoticeArgs) : {}),
    ...(isRecord(message.noticePhrases) ? (message.noticePhrases as NoticePhraseArgs) : {})
  };
  const text = renderNoticeText(locale, message.noticeKind, args);
  return text === undefined || text === message.text ? message : { ...message, text };
};
