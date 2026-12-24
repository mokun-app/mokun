/**
 * Renders a `DisplayPhrase` from one language's step tables. The
 * same function renders the stored base text and each connection's language,
 * so a phrase and the field it fills cannot drift apart.
 */

import { truncate } from "../../../utils/text-utils.js";
import { isRecord } from "../../../utils/unknown-record.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import {
  STEP_PROSE_EN,
  STEP_PROSE_REQUIRED_ARGS,
  type PhraseArgs,
  type StepProseKey,
  type StepProseTable
} from "./step-prose-en.js";
import { STEP_TITLES_EN, type StepTitleTable } from "./step-titles-en.js";

export interface StepPhraseTables {
  titles: StepTitleTable;
  prose: StepProseTable;
}

export const BASE_STEP_PHRASE_TABLES: StepPhraseTables = {
  titles: STEP_TITLES_EN,
  prose: STEP_PROSE_EN
};

/** A catalog phrase with its data args. */
export function phrase(
  key: StepProseKey,
  args?: Record<string, string | number | DisplayPhrase>
): DisplayPhrase {
  return args && Object.keys(args).length > 0 ? { key, args } : { key };
}

/**
 * Parts joined by a layout phrase (`ask.layout.*`: paragraphs, lines, a list),
 * folded from the right so each language's separator applies between parts.
 */
export function joinedPhrase(
  layout: StepProseKey,
  parts: readonly [DisplayPhrase, ...DisplayPhrase[]]
): DisplayPhrase {
  const [first, ...rest] = parts;
  return rest.length === 0
    ? first
    : phrase(layout, {
        first,
        rest: joinedPhrase(layout, rest as [DisplayPhrase, ...DisplayPhrase[]])
      });
}

/** Data shown as is in every language. */
export function textPhrase(text: string): DisplayPhrase {
  return { key: "text", args: { text } };
}

/** The args with nested phrases rendered in the same language; undefined when one cannot render. */
function phraseArgs(tables: StepPhraseTables, value: unknown): PhraseArgs | undefined {
  if (value === undefined) return {};
  if (!isRecord(value)) return undefined;
  const args: Record<string, string | number> = {};
  for (const [key, arg] of Object.entries(value)) {
    if (typeof arg === "string" || typeof arg === "number") {
      args[key] = arg;
      continue;
    }
    const nested = isRecord(arg) ? renderOne(tables, arg) : undefined;
    if (nested === undefined) return undefined;
    args[key] = nested;
  }
  return args;
}

/** `{name}` placeholders filled from `args`; undefined when one is missing. */
function fill(template: string, args: PhraseArgs): string | undefined {
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = args[name];
    if (value === undefined) missing = true;
    return String(value);
  });
  return missing ? undefined : text;
}

function renderOne(tables: StepPhraseTables, phrase: unknown): string | undefined {
  if (!isRecord(phrase) || typeof phrase.key !== "string") return undefined;
  const args = phraseArgs(tables, phrase.args);
  if (!args) return undefined;
  const key = phrase.key;
  let text: string | undefined;
  if (key === "text") {
    text = typeof args.text === "string" ? args.text : undefined;
  } else if (Object.hasOwn(tables.titles, key)) {
    text = tables.titles[key as keyof StepTitleTable];
  } else if (Object.hasOwn(tables.prose, key)) {
    const template = tables.prose[key as StepProseKey];
    if (typeof template === "string") {
      text = fill(template, args);
    } else {
      const required = STEP_PROSE_REQUIRED_ARGS[key as StepProseKey] ?? [];
      text = required.every((name) => args[name] !== undefined) ? template(args) : undefined;
    }
  }
  if (text !== undefined && typeof phrase.truncate === "number") {
    const suffix = tables.prose["result.truncated"];
    text = typeof suffix === "string" ? truncate(text, phrase.truncate, suffix) : text;
  }
  if (text === undefined || phrase.capitalize !== true) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A phrase (or a " · "-joined list) in one language; undefined when any part cannot render. */
export function renderPhrase(tables: StepPhraseTables, phrase: unknown): string | undefined {
  if (!Array.isArray(phrase)) return renderOne(tables, phrase);
  const parts = phrase.map((part) => renderOne(tables, part));
  return parts.every((part): part is string => part !== undefined) ? parts.join(" · ") : undefined;
}

/** The base-language text of a phrase built in this runtime (always renders). */
export function renderBasePhrase(phrase: DisplayPhrase | DisplayPhrase[]): string {
  return renderPhrase(BASE_STEP_PHRASE_TABLES, phrase) ?? "";
}
