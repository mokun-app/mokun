/**
 * Step display text of the display catalog
 * (`contracts/ui-locale.json`): the title, subtitle and summary of a
 * turn step come from catalog keys (`StepPhrases`) wherever they are not
 * data. A tool message's result body (`text`) comes from the catalog the same
 * way (`phrases.body`). The stored fields keep their base-language rendering;
 * the wire shows each field in the connection's language — only where the
 * field still holds exactly that rendering, so a field a later step rewrote
 * stays as it is.
 */

import { isRecord } from "../../../utils/unknown-record.js";
import {
  BASE_DISPLAY_LOCALE,
  isDisplayLocale,
  type DisplayLocale
} from "../../../utils/display-locale.js";
import type { LiveTurnLocalizer, WireMessageLocalizer } from "./wire-localizer-types.js";
import { BASE_STEP_PHRASE_TABLES, renderPhrase, type StepPhraseTables } from "./render-phrase.js";
import { STEP_PROSE_DE } from "./step-prose-de.js";
import { STEP_PROSE_ES } from "./step-prose-es.js";
import { STEP_PROSE_FR } from "./step-prose-fr.js";
import { STEP_PROSE_JA } from "./step-prose-ja.js";
import { STEP_PROSE_ZH_HANS } from "./step-prose-zh-hans.js";
import { STEP_TITLES_DE } from "./step-titles-de.js";
import { STEP_TITLES_ES } from "./step-titles-es.js";
import { STEP_TITLES_FR } from "./step-titles-fr.js";
import { STEP_TITLES_JA } from "./step-titles-ja.js";
import { STEP_TITLES_ZH_HANS } from "./step-titles-zh-hans.js";

type WireRecord = Record<string, unknown>;

export const STEP_PHRASE_CATALOGS: { readonly [L in DisplayLocale]: StepPhraseTables } = {
  en: BASE_STEP_PHRASE_TABLES,
  de: { titles: STEP_TITLES_DE, prose: STEP_PROSE_DE },
  es: { titles: STEP_TITLES_ES, prose: STEP_PROSE_ES },
  fr: { titles: STEP_TITLES_FR, prose: STEP_PROSE_FR },
  "zh-Hans": { titles: STEP_TITLES_ZH_HANS, prose: STEP_PROSE_ZH_HANS },
  ja: { titles: STEP_TITLES_JA, prose: STEP_PROSE_JA }
};

/** A step phrase (or a " · "-joined list) in `locale`, or undefined when it cannot render. */
export function renderStepPhrase(locale: DisplayLocale, phrase: unknown): string | undefined {
  return renderPhrase(STEP_PHRASE_CATALOGS[locale], phrase);
}

const STEP_FIELDS = ["title", "subtitle", "summary", "outcome", "activity"] as const;

/** One step / presentation record with its catalog fields in `locale`. */
function localizeStepFields(record: WireRecord, locale: DisplayLocale): WireRecord {
  const phrases = record.phrases;
  if (!isRecord(phrases)) return record;
  let next: WireRecord | undefined;
  for (const field of STEP_FIELDS) {
    const base = renderStepPhrase(BASE_DISPLAY_LOCALE, phrases[field]);
    if (base === undefined || record[field] !== base) continue;
    const localized = renderStepPhrase(locale, phrases[field]);
    if (localized === undefined || localized === base) continue;
    next ??= { ...record };
    next[field] = localized;
  }
  return localizeActions(next ?? record, phrases.actions, locale);
}

/** The `actions` lines a catalog phrase wrote, in `locale`, where a line still holds its base rendering. */
function localizeActions(record: WireRecord, phrases: unknown, locale: DisplayLocale): WireRecord {
  if (!Array.isArray(phrases) || !Array.isArray(record.actions)) return record;
  const swaps = new Map<unknown, string>();
  for (const line of phrases) {
    const base = renderStepPhrase(BASE_DISPLAY_LOCALE, line);
    const localized = renderStepPhrase(locale, line);
    if (base !== undefined && localized !== undefined && localized !== base) {
      swaps.set(base, localized);
    }
  }
  if (swaps.size === 0) return record;
  return { ...record, actions: record.actions.map((line: unknown) => swaps.get(line) ?? line) };
}

/** Per language and source step: an unchanged step keeps its localized object (patch identity). */
const stepCache = new Map<string, WeakMap<object, WireRecord>>();

function localizeStep(step: unknown, locale: DisplayLocale): unknown {
  if (!isRecord(step)) return step;
  let cache = stepCache.get(locale);
  if (!cache) {
    cache = new WeakMap();
    stepCache.set(locale, cache);
  }
  const cached = cache.get(step);
  if (cached) return cached;
  const localized = localizeBrowserCard(localizeStepFields(step, locale), locale);
  cache.set(step, localized);
  return localized;
}

/** A step list in `locale`; the same array when no step changed. */
function localizeSteps(steps: unknown, locale: DisplayLocale): unknown {
  if (!Array.isArray(steps)) return steps;
  const localized = steps.map((step) => localizeStep(step, locale));
  return localized.every((step, index) => step === steps[index]) ? steps : localized;
}

/** A turn's collapse header in `locale`, where it still holds its base rendering. */
function localizeCollapse(turn: WireRecord, locale: DisplayLocale): WireRecord {
  const phrases = turn.collapsePhrases;
  if (!Array.isArray(phrases)) return turn;
  const base = renderStepPhrase(BASE_DISPLAY_LOCALE, phrases);
  if (base === undefined || base !== turn.collapseSummary) return turn;
  const localized = renderStepPhrase(locale, phrases);
  return localized === undefined || localized === base
    ? turn
    : { ...turn, collapseSummary: localized };
}

/** Per language and source group list: an unchanged list keeps its localized array (patch identity). */
const groupsCache = new Map<string, WeakMap<object, unknown[]>>();

/** A group's headline and chips in `locale`, where each text still holds its phrase's base rendering. */
function localizeGroup(group: unknown, locale: DisplayLocale): unknown {
  if (!isRecord(group)) return group;
  let next = localizePhrased(group, [["headlineText", "headline"]], locale);
  if (Array.isArray(group.chips)) {
    const source: unknown[] = group.chips;
    const chips = source.map((chip) =>
      isRecord(chip) ? localizePhrased(chip, [["text", "phrase"]], locale) : chip
    );
    if (chips.some((chip, index) => chip !== source[index])) next = { ...next, chips };
  }
  return next;
}

/** A turn's group headers in `locale`; the same array when nothing changed. */
function localizeGroups(groups: unknown, locale: DisplayLocale): unknown {
  if (!Array.isArray(groups)) return groups;
  let cache = groupsCache.get(locale);
  if (!cache) {
    cache = new WeakMap();
    groupsCache.set(locale, cache);
  }
  const cached = cache.get(groups);
  if (cached) return cached;
  const localized = groups.map((group) => localizeGroup(group, locale));
  const result = localized.every((group, index) => group === groups[index]) ? groups : localized;
  cache.set(groups, result);
  return result;
}

/** A turn presentation (live or finished) with its steps, collapse header and group headers in `locale`. */
function localizeTurn(turn: WireRecord, locale: DisplayLocale): WireRecord {
  const steps = localizeSteps(turn.steps, locale);
  const groups = localizeGroups(turn.groups, locale);
  const withSteps = steps === turn.steps ? turn : { ...turn, steps };
  const withGroups = groups === turn.groups ? withSteps : { ...withSteps, groups };
  return localizeCollapse(withGroups, locale);
}

function catalogLocale(locale: string): DisplayLocale | undefined {
  return locale !== BASE_DISPLAY_LOCALE && isDisplayLocale(locale) ? locale : undefined;
}

/** A sub-agent run record: its step rows and the activity line when it is a step title. */
function localizeSubAgentRun(run: WireRecord, locale: DisplayLocale): WireRecord {
  const steps = localizeSteps(run.steps, locale);
  let next = steps === run.steps ? run : { ...run, steps };
  const base = renderStepPhrase(BASE_DISPLAY_LOCALE, run.activityPhrase);
  if (base !== undefined && base === run.activity) {
    const localized = renderStepPhrase(locale, run.activityPhrase);
    if (localized !== undefined && localized !== base) next = { ...next, activity: localized };
  }
  return next;
}

/** A tool message's result body in `locale`, where `text` still holds the body phrase's base rendering. */
function localizeBody(message: WireRecord, locale: DisplayLocale): WireRecord {
  const presentation = message.presentation;
  const phrases = isRecord(presentation) ? presentation.phrases : undefined;
  const body = isRecord(phrases) ? phrases.body : undefined;
  if (body === undefined || typeof message.text !== "string") return message;
  const base = renderStepPhrase(BASE_DISPLAY_LOCALE, body)?.trim();
  if (base === undefined || base !== message.text) return message;
  const localized = renderStepPhrase(locale, body)?.trim();
  return localized === undefined || localized === base ? message : { ...message, text: localized };
}

/** The fields of `item` that still hold their phrase's base rendering, in `locale`. */
function localizePhrased(
  item: WireRecord,
  pairs: readonly (readonly [field: string, source: string])[],
  locale: DisplayLocale
): WireRecord {
  let next = item;
  for (const [field, source] of pairs) {
    const base = renderStepPhrase(BASE_DISPLAY_LOCALE, item[source]);
    if (base === undefined || item[field] !== base) continue;
    const localized = renderStepPhrase(locale, item[source]);
    if (localized !== undefined && localized !== base) next = { ...next, [field]: localized };
  }
  return next;
}

/** A browser step card's title and step labels (`browser-step-card.ts`) in `locale`. */
function localizeBrowserCard(step: WireRecord, locale: DisplayLocale): WireRecord {
  const browser = step.browser;
  const card = isRecord(browser) ? browser.card : undefined;
  if (!isRecord(browser) || !isRecord(card)) return step;
  const titled = localizePhrased(
    card,
    [
      ["title", "titlePhrase"],
      ["ownBrowser", "ownBrowserPhrase"]
    ],
    locale
  );
  const rows: unknown[] = Array.isArray(card.steps) ? card.steps : [];
  const labelled = rows.map((row) =>
    isRecord(row) ? localizePhrased(row, [["label", "labelPhrase"]], locale) : row
  );
  const changed = labelled.some((row, index) => row !== rows[index]);
  const next = changed ? { ...titled, steps: labelled } : titled;
  return next === card ? step : { ...step, browser: { ...browser, card: next } };
}

const FACT_PHRASES = [
  ["label", "labelPhrase"],
  ["value", "valuePhrase"]
] as const;
const LIST_PHRASES = [
  ["rawLabel", "rawLabelPhrase"],
  ["moreLabel", "moreLabelPhrase"]
] as const;

const OUTPUT_PHRASES = [["rawLabel", "rawLabelPhrase"]] as const;
const FAILURE_PHRASES = [["failure", "failurePhrase"]] as const;

/** The field labels of a list's records in `locale`. */
function localizeListRecords(list: WireRecord, locale: DisplayLocale): WireRecord {
  const source: unknown[] = Array.isArray(list.records) ? list.records : [];
  const records = source.map((record) => {
    if (!isRecord(record) || !Array.isArray(record.fields)) return record;
    const fields: unknown[] = record.fields;
    const labelled = fields.map((field) =>
      isRecord(field) ? localizePhrased(field, [["label", "labelPhrase"]], locale) : field
    );
    return labelled.some((field, index) => field !== fields[index])
      ? { ...record, fields: labelled }
      : record;
  });
  return records.some((record, index) => record !== source[index]) ? { ...list, records } : list;
}

/** A tool message's expanded-row facts, list controls and fixed wordings in `locale`. */
function localizeDetail(presentation: WireRecord, locale: DisplayLocale): WireRecord {
  const detail = presentation.detail;
  if (!isRecord(detail)) return presentation;
  let next = detail;
  if (Array.isArray(detail.facts)) {
    const source: unknown[] = detail.facts;
    const facts = source.map((fact) =>
      isRecord(fact) ? localizePhrased(fact, FACT_PHRASES, locale) : fact
    );
    if (facts.some((fact, index) => fact !== source[index])) next = { ...next, facts };
  }
  if (isRecord(detail.list)) {
    const list = localizeListRecords(localizePhrased(detail.list, LIST_PHRASES, locale), locale);
    if (list !== detail.list) next = { ...next, list };
  }
  if (isRecord(detail.output)) {
    const output = localizePhrased(detail.output, OUTPUT_PHRASES, locale);
    if (output !== detail.output) next = { ...next, output };
  }
  next = localizePhrased(next, FAILURE_PHRASES, locale);
  return next === detail ? presentation : { ...presentation, detail: next };
}

/** A message's step display text: its presentation, its finished turn's steps, its sub-agent run, its result body. */
export const localizeStepMessage: WireMessageLocalizer = (source, locale) => {
  const target = catalogLocale(locale);
  if (!target) return source;
  const message = localizeBody(source, target);
  const presentation = isRecord(message.presentation)
    ? localizeDetail(localizeStepFields(message.presentation, target), target)
    : message.presentation;
  const turn = message.turnPresentation;
  const turnPresentation = isRecord(turn) ? localizeTurn(turn, target) : turn;
  const run = message.subAgentRun;
  const subAgentRun = isRecord(run) ? localizeSubAgentRun(run, target) : run;
  if (
    presentation === message.presentation &&
    turnPresentation === message.turnPresentation &&
    subAgentRun === message.subAgentRun
  ) {
    return message;
  }
  return { ...message, presentation, turnPresentation, subAgentRun };
};

/** The live turn's steps and collapse header in the connection's language. */
export const localizeLiveTurnSteps: LiveTurnLocalizer = (liveTurn, locale) => {
  const target = catalogLocale(locale);
  if (!target) return liveTurn;
  return localizeTurn(liveTurn, target);
};
