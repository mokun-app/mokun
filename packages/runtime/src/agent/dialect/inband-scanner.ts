/**
 * Streaming block scanner shared by every dialect.
 *
 * A dialect describes its calls as a delimited block (`<tool_call>` …
 * `</tool_call>`); only the *body grammar* differs. This module owns the part
 * that is easy to get wrong — chunk-boundary handling — so a dialect only has
 * to implement `parse(body)`.
 *
 * Chunk safety: while scanning for an opening delimiter the scanner releases
 * text only up to the longest suffix that could still grow into one, and while
 * inside a block it releases nothing until the closer arrives. An unterminated
 * block is reported from `flush()` — never silently dropped.
 *
 * A block the dialect cannot parse, or one that never closed, is an attempted
 * call: it is reported as `malformedCall` (with whatever name / raw argument
 * text `salvage` can still read) so the host repairs or re-asks through the
 * same plane as malformed native tool-call JSON — never delivered as prose.
 */

import { TOOL_PLURAL_TWINS } from "../../contracts/tool-plural-twins.js";
import type { InbandDefect, InbandScanEvent, InbandScanner } from "./dialect-types.js";

export interface ParsedInbandCall {
  name: string;
  arguments: Record<string, unknown>;
  /** Repairs the dialect made while reading the block (`merge_repeated_parameter:<name>`). */
  normalizations?: string[];
  /**
   * The call's own text inside a block that holds several calls. A block with
   * one call needs none: the event carries the whole block.
   */
  raw?: string;
}

export interface BlockScannerSpec {
  open: string;
  close: string;
  /**
   * Parse a block body into its call, or into several when one block holds
   * several calls (each then carries its own `raw`). Returning null reports
   * the block as `malformedCall`; a known cause is pushed onto `defects`. A
   * refused part of a block whose other calls parsed is a defect with `raw`:
   * the parsed calls run, the refused part is reported as `malformedCall`.
   */
  parse(body: string, defects: InbandDefect[]): ParsedInbandCall | ParsedInbandCall[] | null;
  /**
   * The body proves its own end (a whole JSON object, a closed inner element):
   * an unterminated block with a complete body runs. Without it — verbatim
   * value shapes parse from any prefix — a missing closer means a cut call.
   */
  isComplete?(body: string): boolean;
  /** Best-effort name / raw JSON arguments of a body `parse` rejected. */
  salvage?(body: string): { name?: string; rawArguments?: string };
}

/** Length of the longest suffix of `text` that is a proper prefix of `token`. */
function partialTokenSuffixLength(text: string, token: string): number {
  const max = Math.min(text.length, token.length - 1);
  for (let len = max; len > 0; len--) {
    if (text.endsWith(token.slice(0, len))) return len;
  }
  return 0;
}

/** Longest suffix of `text` that could still grow into one of `tokens`. */
export function longestHeldBack(text: string, tokens: readonly string[]): number {
  let held = 0;
  for (const token of tokens) {
    const len = partialTokenSuffixLength(text, token);
    if (len > held) held = len;
  }
  return held;
}

function malformedEvent(
  spec: BlockScannerSpec,
  body: string,
  unterminated: boolean,
  defects: readonly InbandDefect[]
): InbandScanEvent {
  const partial = defects[0]?.raw !== undefined;
  const salvaged: { name?: string; rawArguments?: string } = partial
    ? { name: defects[0]!.tool }
    : (spec.salvage?.(body) ?? {});
  return {
    type: "malformedCall",
    ...(salvaged.name ? { name: salvaged.name } : {}),
    ...(salvaged.rawArguments !== undefined ? { rawArguments: salvaged.rawArguments } : {}),
    unterminated,
    raw: defects[0]?.raw ?? spec.open + body + (unterminated ? "" : spec.close),
    ...(defects[0] ? { defect: defects[0] } : {})
  };
}

/** The events one block yields: its calls, then any refused part of it. */
function blockEvents(
  spec: BlockScannerSpec,
  body: string,
  unterminated: boolean,
  parseBody: boolean
): InbandScanEvent[] {
  const defects: InbandDefect[] = [];
  const parsed = parseBody ? spec.parse(body, defects) : null;
  const calls = parsed === null ? [] : Array.isArray(parsed) ? parsed : [parsed];
  const refused = defects.filter((defect) => defect.raw);
  const refusedEvents = refused.map((defect) => malformedEvent(spec, body, false, [defect]));
  if (calls.length === 0) {
    return refusedEvents.length > 0
      ? refusedEvents
      : [malformedEvent(spec, body, unterminated, defects)];
  }
  const whole = spec.open + body + (unterminated ? "" : spec.close);
  return [...calls.map((call) => toolCallEvent(call, call.raw ?? whole)), ...refusedEvents];
}

function toolCallEvent(parsed: ParsedInbandCall, raw: string): InbandScanEvent {
  return {
    type: "toolCall",
    name: parsed.name,
    arguments: parsed.arguments,
    raw,
    ...(parsed.normalizations?.length ? { normalizations: parsed.normalizations } : {})
  };
}

class BlockScanner implements InbandScanner {
  private buffer = "";
  private active: BlockScannerSpec | undefined;
  private readonly openTokens: string[];

  constructor(private readonly specs: readonly BlockScannerSpec[]) {
    this.openTokens = specs.map((spec) => spec.open);
  }

  feed(chunk: string): InbandScanEvent[] {
    if (!chunk) return [];
    this.buffer += chunk;
    return this.drain(false);
  }

  flush(): InbandScanEvent[] {
    const events = this.drain(true);
    if (this.active) {
      // The stream ended inside a block: a call the model started and never
      // closed. Complete it only when the body proves its own end.
      const spec = this.active;
      const body = this.buffer;
      this.buffer = "";
      this.active = undefined;
      events.push(...blockEvents(spec, body, true, spec.isComplete?.(body) === true));
    } else if (this.buffer) {
      events.push({ type: "text", text: this.buffer });
      this.buffer = "";
    }
    return events;
  }

  private drain(final: boolean): InbandScanEvent[] {
    const events: InbandScanEvent[] = [];
    for (;;) {
      if (this.active) {
        const closeIdx = this.buffer.indexOf(this.active.close);
        if (closeIdx === -1) return events;
        const body = this.buffer.slice(0, closeIdx);
        const spec = this.active;
        this.buffer = this.buffer.slice(closeIdx + spec.close.length);
        this.active = undefined;
        events.push(...blockEvents(spec, body, false, true));
        continue;
      }

      let bestIdx = -1;
      let bestSpec: BlockScannerSpec | undefined;
      for (const spec of this.specs) {
        const idx = this.buffer.indexOf(spec.open);
        if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
          bestIdx = idx;
          bestSpec = spec;
        }
      }
      if (bestSpec && bestIdx !== -1) {
        if (bestIdx > 0) events.push({ type: "text", text: this.buffer.slice(0, bestIdx) });
        this.buffer = this.buffer.slice(bestIdx + bestSpec.open.length);
        this.active = bestSpec;
        continue;
      }

      const held = final ? 0 : longestHeldBack(this.buffer, this.openTokens);
      const releasable = this.buffer.length - held;
      if (releasable > 0) {
        events.push({ type: "text", text: this.buffer.slice(0, releasable) });
        this.buffer = this.buffer.slice(releasable);
      }
      return events;
    }
  }
}

export function createBlockScanner(specs: readonly BlockScannerSpec[]): InbandScanner {
  return new BlockScanner(specs);
}

/**
 * Schema-driven value coercion for dialects that carry values unquoted.
 *
 * A `string`-typed parameter keeps its text verbatim — this is what makes
 * `C:\new\tab` and a bare `4` survive as the string the model meant. Anything
 * else is JSON; with no schema we best-effort JSON-parse and fall back to the
 * literal text.
 */
export function coerceInbandValue(text: string, schemaType: unknown): unknown {
  const type: unknown = Array.isArray(schemaType)
    ? (schemaType as unknown[]).find((entry) => entry !== "null")
    : schemaType;
  if (type === "string") return text;
  const trimmed = text.trim();
  if (!trimmed) return type === undefined ? text : undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    if (type === "boolean") {
      if (trimmed === "true") return true;
      if (trimmed === "false") return false;
    }
    return text;
  }
}

/** Where a refused repeat is recorded: the call's tool and the block's defect list. */
export interface RepeatRefusal {
  tool: string;
  defects: InbandDefect[];
}

/** Records a repeated non-array parameter; always false, the block is malformed. */
export function refuseRepeatedParameter(refusal: RepeatRefusal, parameter: string): false {
  refusal.defects.push({ code: "repeated_parameter", tool: refusal.tool, parameter });
  return false;
}

/** Normalization note: a repeated array parameter whose values were concatenated. */
export const MERGE_REPEATED_PARAMETER_NOTE = "merge_repeated_parameter:";

/**
 * Stores one occurrence of a schema-typed parameter for the unquoted-value
 * dialects. A model may write the same parameter twice in one call. For an
 * ARRAY parameter that only adds items, so the values concatenate and the
 * repair is noted. A scalar with a declared plural twin (`url` → `urls`,
 * `tool-arg-targets.ts`) asked for several values: each repeat joins the twin,
 * which the airlock then folds with the scalar. For any other declared type a
 * repeat is ambiguous (which value did the model mean?), so the caller reports
 * the block as malformed and it is re-asked. A repeat is never resolved by
 * keeping the last value. Returns false when the block must be reported
 * malformed, after recording the repeat in `refusal.defects`.
 */
export function collectInbandParameter(
  into: Record<string, unknown>,
  key: string,
  value: unknown,
  schemaType: unknown,
  notes: string[],
  refusal: RepeatRefusal
): boolean {
  if (!Object.prototype.hasOwnProperty.call(into, key)) {
    into[key] = value;
    return true;
  }
  const type: unknown = Array.isArray(schemaType)
    ? (schemaType as unknown[]).find((entry) => entry !== "null")
    : schemaType;
  const items = (entry: unknown): unknown[] => (Array.isArray(entry) ? entry : [entry]);
  if (type === "array") {
    into[key] = [...items(into[key]), ...items(value)];
  } else {
    const plural = TOOL_PLURAL_TWINS[refusal.tool]?.[key];
    if (plural === undefined) return refuseRepeatedParameter(refusal, key);
    into[plural] = [...(into[plural] === undefined ? [] : items(into[plural])), value];
  }
  const note = `${MERGE_REPEATED_PARAMETER_NOTE}${key}`;
  if (!notes.includes(note)) notes.push(note);
  return true;
}

export const STRAY_PARAMETER_OPEN_NOTE = "stray_parameter_open:";

/**
 * Re-keys a parameter whose opener carried no value. A model may write an
 * extra opener (often a tool's name) right before the real one; the lazy close
 * match then reads the stray key with the inner opener as the start of its
 * value. `opener` matches one opening tag of the dialect at the start of the
 * value and captures its key. Only a key the tool does not declare is re-keyed:
 * a declared string may legitimately start with markup and stays verbatim.
 */
export function rekeyStrayParameterOpen(
  tool: { parameters?: Record<string, unknown> } | undefined,
  key: string,
  value: string,
  opener: RegExp,
  notes: string[]
): { key: string; value: string } {
  let current = { key, value };
  while (tool !== undefined && propertySchema(tool, current.key) === undefined) {
    const inner = opener.exec(current.value);
    const innerKey = inner?.[1]?.trim();
    if (!inner || !innerKey) break;
    const note = `${STRAY_PARAMETER_OPEN_NOTE}${current.key}`;
    if (!notes.includes(note)) notes.push(note);
    current = { key: innerKey, value: current.value.slice(inner[0].length) };
  }
  return current;
}

/** Property schema for `name` inside a tool's parameter object, if declared. */
export function propertySchema(
  tool: { parameters?: Record<string, unknown> } | undefined,
  name: string
): Record<string, unknown> | undefined {
  const properties = tool?.parameters?.properties;
  if (!properties || typeof properties !== "object") return undefined;
  const entry = (properties as Record<string, unknown>)[name];
  return entry && typeof entry === "object" ? (entry as Record<string, unknown>) : undefined;
}
