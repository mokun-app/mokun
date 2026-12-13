/**
 * A loaded skill body as conversation content. The body is written into
 * history once, where the skill was loaded (the `load_skill` result, or an
 * appended context message for a `/` command), so the
 * request prefix never moves. The delimiters are the one contract between the
 * writers, the aging policy (a body is never pruned as a large result) and the
 * reducers that re-seat a still-active body after compaction.
 */

import { FULLWIDTH_LEFT_BRACKET } from "../agent/provenance/control-marker-neutralizer.js";

const OPEN = "[skill body: ";
const CLOSE = "[/skill body]";
const BODY_PATTERN = /^\[skill body: ([^\]\n]+)\]\n[\s\S]*?^\[\/skill body\]$/gm;

export interface SkillBodySpan {
  id: string;
  /** The delimited block, ready to be written into history again. */
  text: string;
}

/** A line of skill text that would open or close a span: its bracket drops to the full-width form. */
const DELIMITER_LINE_OPEN_RE = /^\[(?=skill body: |\/skill body\])/gm;

/** The delimited block of one skill's rendered body; the skill's own text cannot open or close a span. */
export function wrapSkillBody(id: string, block: string): string {
  const inert = block.replace(DELIMITER_LINE_OPEN_RE, FULLWIDTH_LEFT_BRACKET);
  return `${OPEN}${id}]\n${inert.trim()}\n${CLOSE}`;
}

/** Every delimited skill body in `content`, in order. */
export function skillBodiesIn(content: unknown): SkillBodySpan[] {
  if (typeof content !== "string" || !content.includes(OPEN)) return [];
  return [...content.matchAll(BODY_PATTERN)].map((match) => ({ id: match[1]!, text: match[0] }));
}

/** A submit context message that carries skill bodies (it is committed to history, not tail-served). */
export function isSkillBodyContext(text: string): boolean {
  return text.startsWith(OPEN);
}

/** What a skill body is read from: system messages and `load_skill` results, never foreign text. */
interface SkillBodyHolder {
  role: string;
  content?: unknown;
  tool_call_id?: string;
  tool_calls?: ReadonlyArray<{ id: string; function: { name: string } }>;
}

const LOAD_SKILL_TOOL = "load_skill";

function holdersOf(messages: readonly SkillBodyHolder[]): (message: SkillBodyHolder) => boolean {
  const loadCalls = new Set<string>();
  for (const message of messages) {
    for (const call of message.tool_calls ?? []) {
      if (call.function.name === LOAD_SKILL_TOOL) loadCalls.add(call.id);
    }
  }
  return (message) =>
    message.role === "system" ||
    (message.role === "tool" &&
      message.tool_call_id !== undefined &&
      loadCalls.has(message.tool_call_id));
}

/** The skill ids whose body is in `messages`. */
export function presentSkillBodyIds(messages: readonly SkillBodyHolder[]): Set<string> {
  const holds = holdersOf(messages);
  const ids = new Set<string>();
  for (const message of messages) {
    if (!holds(message)) continue;
    for (const span of skillBodiesIn(message.content)) ids.add(span.id);
  }
  return ids;
}

/**
 * The bodies of `activeIds` that `messages[0, keepStart)` hold and
 * `messages[keepStart..]` lacks — the newest copy of each. A reducer
 * re-seats these behind its summary; an inactive skill is not carried.
 */
export function droppedActiveSkillBodies(
  messages: readonly SkillBodyHolder[],
  keepStart: number,
  activeIds: ReadonlySet<string> | undefined
): SkillBodySpan[] {
  if (!activeIds || activeIds.size === 0) return [];
  const holds = holdersOf(messages);
  const kept = new Set<string>();
  const dropped = new Map<string, SkillBodySpan>();
  messages.forEach((message, index) => {
    if (!holds(message)) return;
    for (const span of skillBodiesIn(message.content)) {
      if (index >= keepStart) kept.add(span.id);
      else if (activeIds.has(span.id)) dropped.set(span.id, span);
    }
  });
  return [...dropped.values()].filter((span) => !kept.has(span.id));
}
