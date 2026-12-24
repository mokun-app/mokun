/**
 * One sentence per MCP tool that says, in the dialog's language, what a call
 * will do ("Runs R code in your RStudio session."), above the call's fields.
 * The model writes it once per tool, language and declaration, from the
 * tool's name, description and input schema alone (`mcp-tool-sentence-pass.ts`)
 * — never from a call's values or the chat, so nothing the agent read can word
 * it. A sentence may name a short required field as `{field}`; the runtime
 * fills it from the call, so the value shown is the one that runs.
 */

import { createHash } from "node:crypto";

import { parseJsonLenient } from "../../tools/json-repair.js";
import { isRecord } from "../../utils/unknown-record.js";
import { truncateStart } from "../../utils/text-utils.js";
import { ellipsizeToWidth, glyphWidthUnits } from "../../utils/text-segmentation.js";
import { stripHiddenText } from "../provenance/hidden-text-sanitizer.js";
import { DISPLAY_LOCALES, type DisplayLocale } from "../../utils/display-locale.js";
import type { McpToolFacts } from "../../mcp/mcp-tool-ownership.js";

/** A tool's sentence templates by language. */
export type ToolSentences = Partial<Record<DisplayLocale, string>>;

/** Width of a sentence template, in Latin glyph widths. @provenance cap */
const SENTENCE_MAX_WIDTH = 160;
/** Width of a value filled into a sentence; the field below shows it whole. @provenance design */
const FILLED_VALUE_MAX_WIDTH = 48;
/** Characters of a tool description quoted in the brief. @provenance cap */
const BRIEF_DESCRIPTION_MAX_CHARS = 600;

/** Part of every store key: a changed brief words every tool anew. @provenance contract */
const BRIEF_VERSION = 2;

const PLACEHOLDER_RE = /\{([^{}]*)\}/gu;
const LINK_RE = /\b[a-z][a-z0-9+.-]*:\/\//iu;
const PLACEHOLDER_TYPES: ReadonlySet<unknown> = new Set(["string", "number", "integer"]);

/** The store key of a tool's sentences: its bridged name and a digest of what it declares. */
export function mcpToolSentenceKey(toolName: string, facts: McpToolFacts): string {
  const declared = JSON.stringify([
    BRIEF_VERSION,
    facts.title ?? "",
    facts.description,
    facts.inputSchema ?? {}
  ]);
  const digest = createHash("sha256").update(declared).digest("hex").slice(0, 16);
  return `${toolName}#${digest}`;
}

function propertySchemas(facts: McpToolFacts): Record<string, unknown> {
  const properties = facts.inputSchema?.properties;
  return isRecord(properties) ? properties : {};
}

/** Required fields with a short scalar value: the only ones a sentence may name. */
export function sentenceFields(facts: McpToolFacts): string[] {
  const required = facts.inputSchema?.required;
  const properties = propertySchemas(facts);
  return (Array.isArray(required) ? (required as unknown[]) : []).filter(
    (key): key is string =>
      typeof key === "string" &&
      isRecord(properties[key]) &&
      (PLACEHOLDER_TYPES.has(properties[key].type) || Array.isArray(properties[key].enum))
  );
}

function singleLine(text: string): string {
  return stripHiddenText(text)
    .text.replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/** A template as written, or undefined when it names an unknown field, links out or runs long. */
export function validSentence(raw: unknown, fields: readonly string[]): string | undefined {
  if (typeof raw !== "string") return undefined;
  const text = singleLine(raw);
  if (!/\p{L}/u.test(text) || LINK_RE.test(text)) return undefined;
  if (glyphWidthUnits(text) > SENTENCE_MAX_WIDTH) return undefined;
  for (const [, name] of text.matchAll(PLACEHOLDER_RE)) {
    if (!name || !fields.includes(name)) return undefined;
  }
  return text.replace(PLACEHOLDER_RE, "").includes("{") ||
    text.replace(PLACEHOLDER_RE, "").includes("}")
    ? undefined
    : text;
}

/** One tool as the brief lists it: what it declares, never a call. */
function briefEntry(toolName: string, facts: McpToolFacts): Record<string, unknown> {
  const properties = propertySchemas(facts);
  const fields = sentenceFields(facts).map((name) => {
    const schema = isRecord(properties[name]) ? properties[name] : {};
    return {
      name,
      ...(typeof schema.title === "string" ? { title: singleLine(schema.title) } : {}),
      ...(typeof schema.description === "string"
        ? { description: singleLine(schema.description).slice(0, BRIEF_DESCRIPTION_MAX_CHARS) }
        : {})
    };
  });
  return {
    tool: toolName,
    ...(facts.title ? { title: facts.title } : {}),
    description: singleLine(facts.description).slice(0, BRIEF_DESCRIPTION_MAX_CHARS),
    fields
  };
}

/** The isolated request's two messages for `tools`, keyed by their bridged names. */
export function mcpToolSentenceBrief(tools: ReadonlyArray<{ name: string; facts: McpToolFacts }>): {
  system: string;
  user: string;
} {
  const languages = DISPLAY_LOCALES.join(", ");
  return {
    system: [
      "You word approval dialogs. For each tool below, write ONE short sentence that tells a",
      "person without technical knowledge what a call of the tool does, from their point of",
      'view, in the present tense (e.g. "Runs R code in your RStudio session."). Say what it',
      "does, not whether it is safe. Write it in each of these languages: " + languages + ".",
      'German and Spanish address the reader informally ("du", "tú"); French formally.',
      "You may name a field of the tool as {name} where the sentence needs its value; only",
      "the fields listed for that tool, only where a short value (a name, a title, an",
      "address, a path) reads well inside a sentence, never for long text such as code or a",
      "message body, nor for an internal id or element reference a person cannot read.",
      "The assistant makes the call, not the reader: never say the reader provides a value.",
      "No links, no markdown.",
      'Reply with JSON only: {"<tool>": {"en": "…", "de": "…", …}, …}.'
    ].join(" "),
    user: JSON.stringify(tools.map(({ name, facts }) => briefEntry(name, facts)))
  };
}

/** The sentences a reply holds for `tools`, by bridged name; a tool with none is left out. */
export function parseMcpToolSentenceReply(
  raw: string,
  tools: ReadonlyArray<{ name: string; facts: McpToolFacts }>
): Map<string, ToolSentences> {
  const parsed = parseJsonLenient(raw, { extractFromProse: true, expectRoot: "object" });
  const out = new Map<string, ToolSentences>();
  if (!parsed.ok || !isRecord(parsed.value)) return out;
  for (const { name, facts } of tools) {
    const byLocale = parsed.value[name];
    if (!isRecord(byLocale)) continue;
    const fields = sentenceFields(facts);
    const sentences: ToolSentences = {};
    for (const locale of DISPLAY_LOCALES) {
      const sentence = validSentence(byLocale[locale], fields);
      if (sentence) sentences[locale] = sentence;
    }
    if (Object.keys(sentences).length > 0) out.set(name, sentences);
  }
  return out;
}

function filledValue(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return undefined;
  const line = singleLine(value);
  if (!line) return undefined;
  if (glyphWidthUnits(line) <= FILLED_VALUE_MAX_WIDTH) return line;
  // One unbroken token (a path, an address, an id) says the most at its end: keep the end.
  return /\s/u.test(line)
    ? ellipsizeToWidth(line, FILLED_VALUE_MAX_WIDTH, glyphWidthUnits)
    : truncateStart(line, FILLED_VALUE_MAX_WIDTH);
}

/** Each language's sentence with the call's values in place; a language whose field is empty drops out. */
export function fillMcpToolSentences(
  sentences: ToolSentences | undefined,
  args: Record<string, unknown>
): ToolSentences | undefined {
  if (!sentences) return undefined;
  const filled: ToolSentences = {};
  for (const locale of DISPLAY_LOCALES) {
    const template = sentences[locale];
    if (!template) continue;
    let complete = true;
    const text = template.replace(PLACEHOLDER_RE, (_match, name: string) => {
      const value = filledValue(args[name]);
      if (value === undefined) complete = false;
      return value ?? "";
    });
    if (complete) filled[locale] = text;
  }
  return Object.keys(filled).length > 0 ? filled : undefined;
}
