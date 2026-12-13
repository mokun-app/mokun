/**
 * Harness blocks of the display catalog
 * (`contracts/ui-locale.json`): the stop line of a stopped run and the
 * still-open note of a delivered answer. The answer's stored text keeps their
 * base-language rendering; the wire swaps each block, found verbatim, for its
 * rendering in the connection's language (`localizeHarnessBlocksMessage`,
 * registered in `WIRE_LOCALIZERS`). Model-facing text never reads this table.
 */

import { isRecord } from "../../../utils/unknown-record.js";
import { renderLegacyOpenWorkNote } from "../../done-arbitration.js";
import type { HarnessTextBlock } from "../../agent-store-types.js";
import type { HarnessStopArgs, HarnessStopCode } from "../../harness-stop.js";
import { BASE_DISPLAY_LOCALE, isDisplayLocale, type DisplayLocale } from "../display-locale.js";
import type { WireMessageLocalizer } from "../localize-wire.js";
import type { HarnessBlockCatalog } from "./harness-block-catalog-types.js";
import { HARNESS_BLOCKS_DE } from "./harness-blocks-de.js";
import { HARNESS_BLOCKS_EN } from "./harness-blocks-en.js";
import { HARNESS_BLOCKS_ES } from "./harness-blocks-es.js";
import { HARNESS_BLOCKS_FR } from "./harness-blocks-fr.js";
import { HARNESS_BLOCKS_JA } from "./harness-blocks-ja.js";
import { HARNESS_BLOCKS_ZH_HANS } from "./harness-blocks-zh-hans.js";

export const HARNESS_BLOCK_CATALOGS: { readonly [L in DisplayLocale]: HarnessBlockCatalog } = {
  en: HARNESS_BLOCKS_EN,
  de: HARNESS_BLOCKS_DE,
  es: HARNESS_BLOCKS_ES,
  fr: HARNESS_BLOCKS_FR,
  "zh-Hans": HARNESS_BLOCKS_ZH_HANS,
  ja: HARNESS_BLOCKS_JA
};

/** A block's text in `locale`, or undefined when its args cannot render it. */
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
      return catalog.openWork(block);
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
    const bases = [renderHarnessBlock(BASE_DISPLAY_LOCALE, block)];
    if (block.kind === "open_work") bases.push(renderLegacyOpenWorkNote(block));
    for (const base of bases) {
      const at = base ? next.indexOf(base) : -1;
      if (!base || at < 0) continue;
      next = next.slice(0, at) + localized + next.slice(at + base.length);
      break;
    }
  }
  return next;
}

/** An answer's harness blocks in the connection's language (`text` and the presentation summary). */
export const localizeHarnessBlocksMessage: WireMessageLocalizer = (message, locale) => {
  if (locale === BASE_DISPLAY_LOCALE || !isDisplayLocale(locale)) return message;
  if (!Array.isArray(message.harnessBlocks) || typeof message.text !== "string") return message;
  const blocks = message.harnessBlocks.flatMap((value) => harnessBlockOf(value) ?? []);
  if (blocks.length === 0) return message;
  const text = swapBlocks(message.text, blocks, locale);
  if (text === message.text) return message;
  const presentation = message.presentation;
  return {
    ...message,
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
