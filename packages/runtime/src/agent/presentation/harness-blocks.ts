/**
 * Harness blocks of the display catalog
 * (`contracts/ui-locale.json`): the stop line of a stopped run and the
 * still-open note of a delivered answer. The answer's stored text keeps their
 * base-language rendering; the wire swaps each text block, found verbatim, for
 * its rendering in the connection's language and replaces the still-open note
 * by a card (`localizeHarnessBlocksMessage`, registered in `WIRE_LOCALIZERS`).
 * Model-facing text never reads this table.
 */

import { isRecord } from "../../utils/unknown-record.js";
import type { HarnessTextBlock } from "../../contracts/notice-types.js";
import type { HarnessStopArgs, HarnessStopCode } from "../../display-catalog/harness-stop.js";
import { BASE_DISPLAY_LOCALE, type DisplayLocale } from "../../utils/display-locale.js";
import type { WireMessageLocalizer } from "./localize-wire.js";
import type { HarnessBlockCatalog } from "../../display-catalog/harness-block-catalog-types.js";
import { HARNESS_BLOCKS_DE } from "../../display-catalog/harness-blocks-de.js";
import { HARNESS_BLOCKS_EN } from "../../display-catalog/harness-blocks-en.js";
import { HARNESS_BLOCKS_ES } from "../../display-catalog/harness-blocks-es.js";
import { HARNESS_BLOCKS_FR } from "../../display-catalog/harness-blocks-fr.js";
import { HARNESS_BLOCKS_JA } from "../../display-catalog/harness-blocks-ja.js";
import { HARNESS_BLOCKS_ZH_HANS } from "../../display-catalog/harness-blocks-zh-hans.js";
import { cardLocaleOf, openWorkCardOf, stripOpenWorkNote } from "./open-work-card.js";
import { renderLegacyOpenWorkNote, renderOpenWorkNote } from "./open-work-note.js";

export const HARNESS_BLOCK_CATALOGS: { readonly [L in DisplayLocale]: HarnessBlockCatalog } = {
  en: HARNESS_BLOCKS_EN,
  de: HARNESS_BLOCKS_DE,
  es: HARNESS_BLOCKS_ES,
  fr: HARNESS_BLOCKS_FR,
  "zh-Hans": HARNESS_BLOCKS_ZH_HANS,
  ja: HARNESS_BLOCKS_JA
};

/** A text block's rendering in `locale`, or undefined when its args cannot render it (the still-open note is a card). */
export function renderHarnessBlock(
  locale: DisplayLocale,
  block: HarnessTextBlock
): string | undefined {
  const catalog = HARNESS_BLOCK_CATALOGS[locale];
  switch (block.kind) {
    case "stop":
      return catalog.stop(block.code, block.args);
    case "note":
      return catalog.note(block);
    case "open_work":
      return undefined;
  }
}

function noteBlockOf(value: Record<string, unknown>): HarnessTextBlock | undefined {
  if (value.code === "answer_cut_off") return { kind: "note", code: value.code };
  return value.code === "shell_tasks_cancelled" && typeof value.count === "number"
    ? { kind: "note", code: value.code, count: value.count }
    : undefined;
}

/** A wire block, checked: clients and old transcripts may carry anything. */
function harnessBlockOf(value: unknown): HarnessTextBlock | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === "stop" && typeof value.code === "string" && isRecord(value.args)) {
    return {
      kind: "stop",
      code: value.code as HarnessStopCode,
      args: value.args as HarnessStopArgs
    };
  }
  if (value.kind === "note") return noteBlockOf(value);
  if (value.kind !== "open_work" || typeof value.more !== "number") return undefined;
  if (!Array.isArray(value.items)) return undefined;
  const items = value.items.filter(
    (item): item is { status: string; content: string } =>
      isRecord(item) && typeof item.status === "string" && typeof item.content === "string"
  );
  return items.length === value.items.length
    ? { kind: "open_work", items, more: value.more }
    : undefined;
}

/**
 * The words the wire looks for in an answer's stored text to find `blocks`:
 * whoever rewrites that text leaves these passages alone.
 */
export function harnessBlockRenderings(blocks: unknown): string[] {
  if (!Array.isArray(blocks)) return [];
  return blocks.flatMap((value) => {
    const block = harnessBlockOf(value);
    if (!block) return [];
    if (block.kind === "open_work") {
      return [renderOpenWorkNote(block), renderLegacyOpenWorkNote(block)];
    }
    return renderHarnessBlock(BASE_DISPLAY_LOCALE, block) ?? [];
  });
}

/** `text` with each block's base rendering, where found, replaced by its `locale` rendering. */
function swapBlocks(
  text: string,
  blocks: readonly HarnessTextBlock[],
  locale: DisplayLocale
): string {
  let next = text;
  for (const block of blocks) {
    const localized = renderHarnessBlock(locale, block);
    if (!localized) continue;
    const base = renderHarnessBlock(BASE_DISPLAY_LOCALE, block);
    const at = base ? next.indexOf(base) : -1;
    if (!base || at < 0) continue;
    next = next.slice(0, at) + localized + next.slice(at + base.length);
  }
  return next;
}

/** The still-open note taken out of `text`; the card rides beside it. */
function withOpenWorkCard(
  message: Record<string, unknown>,
  locale: DisplayLocale,
  blocks: readonly HarnessTextBlock[]
): Record<string, unknown> {
  const note = blocks.find((block) => block.kind === "open_work");
  if (note?.kind !== "open_work" || typeof message.text !== "string") return message;
  const text = stripOpenWorkNote(message.text, note);
  if (text === undefined) return message;
  const presentation = message.presentation;
  const summary =
    isRecord(presentation) && typeof presentation.summary === "string"
      ? stripOpenWorkNote(presentation.summary, note)
      : undefined;
  return {
    ...message,
    text,
    openWorkCard: openWorkCardOf(HARNESS_BLOCK_CATALOGS[locale].openWork, locale, note),
    ...(isRecord(presentation) && summary !== undefined
      ? { presentation: { ...presentation, summary } }
      : {})
  };
}

/** An answer's harness blocks in the connection's language (`text` and the presentation summary). */
export const localizeHarnessBlocksMessage: WireMessageLocalizer = (message, rawLocale) => {
  if (!Array.isArray(message.harnessBlocks)) return message;
  const blocks = message.harnessBlocks.flatMap((value) => harnessBlockOf(value) ?? []);
  if (blocks.length === 0) return message;
  const locale = cardLocaleOf(rawLocale);
  const carded = withOpenWorkCard(message, locale, blocks);
  if (locale === BASE_DISPLAY_LOCALE || typeof carded.text !== "string") return carded;
  const text = swapBlocks(carded.text, blocks, locale);
  if (text === carded.text) return carded;
  const presentation = carded.presentation;
  return {
    ...carded,
    text,
    ...(isRecord(presentation) && typeof presentation.summary === "string"
      ? {
          presentation: {
            ...presentation,
            summary: swapBlocks(presentation.summary, blocks, locale)
          }
        }
      : {})
  };
};
