/**
 * Google Takeout › My Activity › Gemini Apps, JSON (the HTML flavour is
 * `gemini-takeout-html.ts`): one array of activity
 * records, newest first. A record is one turn — the prompt inside `title`
 * behind a localized verb, the answer as HTML in `safeHtmlItem` — and names
 * its chat only through a `gemini.google.com/app/<id>` link. Every other
 * My Activity product shares the record keys, so the link is the signature.
 */
import { htmlToMarkdown } from "../utils/html-to-markdown.js";
import { asRecord } from "../utils/unknown-record.js";
import type { SniffedFile } from "./detect-format.js";
import { chatIdOfUrl, type Turn } from "./gemini-link.js";
import { readGeminiHtml } from "./gemini-takeout-html.js";
import {
  emptyBundle,
  hasMessages,
  readItem,
  type ImportBundle,
  type ImportedConversation,
  type ImportedMessage
} from "./import-bundle.js";
import {
  cleanAndMask,
  cleanTitle,
  nonEmptyString,
  recordsOf,
  sourceId,
  toEpochMs
} from "./import-text.js";

/** Records scanned for a chat link when sniffing: the newest ones may be Canvas or feedback stubs. @provenance cap */
export const SNIFF_RECORDS = 200;
/** Share of the title-bearing chat records that must open with the same verb for it to be one. @provenance design */
const VERB_SHARE = 0.6;
/** Records that must agree on a verb; a lone record cannot tell its verb from its prompt. @provenance design */
const VERB_MIN_VOTES = 2;
/** Share of titles that must also carry a further word for it to belong to the verb. @provenance design */
const VERB_WORD_SHARE = 0.9;
/** Titles that must agree before a further word joins the verb. @provenance design */
const VERB_WORD_MIN_VOTES = 5;
/** Longest verb prefix considered, in UTF-16 units. @provenance cap */
const VERB_MAX_UNITS = 48;

const BOUNDARY = /[\s\p{P}]/u;

/** The distinct chat ids a record links to, in link order. */
export function geminiChatIds(record: Record<string, unknown>): string[] {
  const urls = [...recordsOf(record.details).map((d) => d.url), record.titleUrl];
  return [...new Set(urls.map(chatIdOfUrl).filter((id) => id !== undefined))];
}

/** Whether a parsed JSON array is Gemini activity: some early record links to a chat. */
export function looksLikeGeminiActivity(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return recordsOf(value.slice(0, SNIFF_RECORDS)).some((r) => geminiChatIds(r).length > 0);
}

function readTurn(record: Record<string, unknown>): Turn | undefined {
  const ids = geminiChatIds(record);
  const title = nonEmptyString(record.title);
  const time = toEpochMs(record.time);
  if (ids.length === 0 || !title || time === undefined) return undefined;
  const html = recordsOf(record.safeHtmlItem)
    .map((item) => (typeof item.html === "string" ? item.html : ""))
    .filter((part) => part.trim() !== "")
    .join("\n");
  const linked = recordsOf(record.subtitles).filter((s) => typeof s.url === "string").length;
  const attached = Array.isArray(record.attachedFiles) ? record.attachedFiles.length : 0;
  return {
    time,
    title,
    html,
    files: Math.max(attached, linked),
    images: record.imageFile ? 1 : 0,
    ids
  };
}

/**
 * The verb every prompt of this account opens with, derived from the data so
 * no language needs a word list: the longest prefix most titles share, cut
 * after its first separator run (whitespace or punctuation). Later words join
 * the verb only when nearly every title shares them, so a verb of several
 * words goes whole while a common first word of the prompts stays. A
 * language that writes no separator after the verb yields none, and titles
 * stay whole.
 */
export function sharedVerb(titles: readonly string[]): string | undefined {
  const needed = Math.max(VERB_MIN_VOTES, Math.ceil(titles.length * VERB_SHARE));
  const nearlyAll = Math.max(VERB_WORD_MIN_VOTES, Math.ceil(titles.length * VERB_WORD_SHARE));
  let pool = titles.map((title) => [...title.slice(0, VERB_MAX_UNITS)]);
  const prefix: string[] = [];
  let verb: string | undefined;
  while (pool.length >= needed) {
    const counts = new Map<string, number>();
    for (const chars of pool) {
      const next = chars[prefix.length];
      if (next) counts.set(next, (counts.get(next) ?? 0) + 1);
    }
    const [best] = [...counts].sort((a, b) => b[1] - a[1]);
    if (!best || best[1] < needed) break;
    if (prefix.length === 0 && BOUNDARY.test(best[0])) return undefined;
    prefix.push(best[0]);
    pool = pool.filter((chars) => chars[prefix.length - 1] === best[0]);
    const endsRun = BOUNDARY.test(best[0]) && !BOUNDARY.test(mostCommonNext(pool, prefix.length));
    if (!endsRun) continue;
    if (verb === undefined) verb = prefix.join("");
    else if (pool.length >= nearlyAll) verb = prefix.join("");
    else break;
  }
  return verb;
}

/** The character most of the pool continues with at `index`; "" when none continues. */
function mostCommonNext(pool: readonly string[][], index: number): string {
  const counts = new Map<string, number>();
  for (const chars of pool) {
    const next = chars[index];
    if (next) counts.set(next, (counts.get(next) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** The chat a branched record belongs to: among its links the one with own records, nearest in time. */
function ownerOf(turn: Turn, singles: ReadonlyMap<string, number[]>): string {
  let best: { id: string; gap: number } | undefined;
  for (const id of turn.ids) {
    for (const time of singles.get(id) ?? []) {
      const gap = Math.abs(time - turn.time);
      if (!best || gap < best.gap) best = { id, gap };
    }
  }
  return best?.id ?? (turn.ids[0] as string);
}

function messagesOf(turn: Turn, verb: string | undefined): ImportedMessage[] {
  const prompt = verb && turn.title.startsWith(verb) ? turn.title.slice(verb.length) : turn.title;
  const out: ImportedMessage[] = [];
  const user = cleanAndMask(prompt).text.trim();
  if (user) out.push({ role: "user", text: user, createdAt: turn.time });
  const answer = cleanAndMask(htmlToMarkdown(turn.html)).text.trim();
  if (answer) out.push({ role: "assistant", text: answer, createdAt: turn.time });
  return out;
}

function conversationOf(id: string, turns: readonly Turn[], verb: string | undefined) {
  const messages = turns.flatMap((turn) => messagesOf(turn, verb));
  const leftOut = {
    images: turns.reduce((n, t) => n + t.images, 0),
    files: turns.reduce((n, t) => n + t.files, 0)
  };
  const first = messages[0];
  const conversation: ImportedConversation = {
    id: sourceId(id, "gemini"),
    title: cleanTitle(first?.text.slice(0, 120), ""),
    createdAt: turns[0]?.time ?? 0,
    updatedAt: turns.at(-1)?.time ?? 0,
    messages,
    ...(leftOut.images + leftOut.files > 0 ? { leftOut } : {})
  };
  return conversation;
}

/** Turns that are not prompts (a different verb, no answer) are dropped once the verb is known. */
function isPrompt(turn: Turn, verb: string | undefined): boolean {
  return !verb || turn.html !== "" || turn.title.startsWith(verb);
}

function appendTo<T>(map: Map<string, T[]>, key: string, item: T): void {
  const list = map.get(key);
  if (list) list.push(item);
  else map.set(key, [item]);
}

export function readGeminiTakeout(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("gemini");
  const turns = new Map<string, Turn>();
  for (const { app, value, file } of files) {
    if (app !== "gemini") continue;
    if (file.base.endsWith(".html")) {
      const html = readItem(bundle, "gemini-takeout.readHtml", () => readGeminiHtml(file.text()));
      bundle.skipped += html?.skipped ?? 0;
      for (const turn of html?.turns ?? []) turns.set(`${turn.time}\n${turn.title}`, turn);
      continue;
    }
    if (!Array.isArray(value)) continue;
    for (const item of value as unknown[]) {
      const turn = readItem(bundle, "gemini-takeout.readTurn", () => {
        const record = asRecord(item);
        return record ? readTurn(record) : undefined;
      });
      if (turn) turns.set(`${turn.time}\n${turn.title}`, turn);
      else bundle.skipped++;
    }
  }
  const all = [...turns.values()].reverse();
  const withAnswer = all.filter((turn) => turn.html !== "").map((turn) => turn.title);
  const verb = sharedVerb(withAnswer);
  const prompts = all.filter((turn) => isPrompt(turn, verb));
  bundle.skipped += all.length - prompts.length;
  const singles = new Map<string, number[]>();
  for (const turn of prompts) {
    const [only] = turn.ids;
    if (turn.ids.length === 1 && only) appendTo(singles, only, turn.time);
  }
  const chats = new Map<string, Turn[]>();
  for (const turn of prompts.sort((a, b) => a.time - b.time)) {
    appendTo(chats, ownerOf(turn, singles), turn);
  }
  for (const [id, group] of chats) {
    const conversation = conversationOf(`gemini-${id}`, group, verb);
    if (hasMessages(conversation)) bundle.conversations.push(conversation);
  }
  return bundle;
}
