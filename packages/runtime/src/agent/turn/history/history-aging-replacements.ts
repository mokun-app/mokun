import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { skillBodiesIn } from "../../../skills/skill-history.js";
import { readIdentity } from "../../../tools/tool-effects-read-targets.js";
import { parseToolArgumentsStrict } from "../../dialect/tool-arg-normalize.js";
import {
  DOC_CONTEXT_SENTINEL,
  buildAgedDocumentContextStub
} from "../../document-attachment-context.js";

/**
 * "User turns ago" for each message index — only USER messages advance age.
 *
 * The sibling `computeSemanticAges` counts assistant messages too, which is
 * right for tool-result pruning (each loop turn really does push results
 * further back). It is wrong for an attached document: a code-mode tool loop
 * produces an assistant message every turn, so a spec PDF aged out after six
 * LOOP turns of a task that typically needs thirty — effectively immediately.
 * A document belongs to the user's request, so its age is measured in user
 * requests.
 */
export function computeUserTurnAges(messages: ProviderMessage[]): number[] {
  const ages = new Array<number>(messages.length);
  let age = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    ages[i] = age;
    if (messages[i]!.role === "user") age++;
  }
  return ages;
}

/** Fast non-cryptographic hash — FNV-1a 32-bit, good enough for content-change detection. */
function simpleStringHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Keep an attached document available for this many USER turns.
 * Counted with `computeUserTurnAges`, not `computeSemanticAges`: the attachment
 * belongs to a request, and a request can take thirty assistant turns.
 */
const DOC_CONTEXT_AGE_LIMIT = 6;

const LARGE_RESULT_AGE_LIMIT = 24;

/**
 * Fresh-work floor for file-read aging: during an active
 * build the agent re-reads its own working files (`server.js` header read
 * four times, twice because the first read was already stubbed). Duplicate
 * reads younger than this stay full even when content is unchanged — the
 * token cost is far below the re-read + re-prefill churn of losing them
 * mid-build. `computeSemanticAges` counts assistant loop turns, so a floor of
 * 40 covers roughly the current user request.
 * @provenance design
 */
const READ_DEDUP_MIN_AGE = 40;

/**
 * Same floor for large-result pruning in an active write window: a
 * write-heavy submit is the one moment a big read is about to be edited
 * against, not archived trivia.
 * @provenance design
 */
const ACTIVE_WRITE_LARGE_RESULT_AGE_FLOOR = 40;

/** Aged stubs must say they can be re-read — the wording is shared. */
export function agedReadStub(path: string): string {
  return `[${path} unchanged since an earlier read this session — content pruned to save context. workspace_read it again if you need the exact bytes.]`;
}

/**
 * Document context aging — stored as a hidden system message immediately
 * before the user message it belongs to. Keep it for that turn, then replace
 * the large extracted text with a tiny marker so future requests and session
 * reuse do not keep paying for the same PDF over and over.
 */
export function replaceAgedDocumentContext(
  messages: ProviderMessage[],
  replacements: Map<number, string>
): void {
  const userTurnAges = computeUserTurnAges(messages);
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    const age = userTurnAges[i] ?? 0;
    if (
      age > DOC_CONTEXT_AGE_LIMIT &&
      typeof msg.content === "string" &&
      msg.content.includes(DOC_CONTEXT_SENTINEL)
    ) {
      if (msg.role === "system") {
        replacements.set(i, buildAgedDocumentContextStub(msg.content));
      } else if (msg.role === "user") {
        const sentinelIdx = msg.content.indexOf(DOC_CONTEXT_SENTINEL);
        const userText = msg.content.slice(0, sentinelIdx).trimEnd();
        const stub = buildAgedDocumentContextStub(msg.content.slice(sentinelIdx));
        replacements.set(i, userText.length > 0 ? `${userText}\n${stub}` : stub);
      }
    }
  }
}

export interface AgingPass {
  messages: ProviderMessage[];
  semanticAges: number[];
  replacements: Map<number, string>;
  activeWriteWindow: boolean;
  /** Messages before this index are never stubbed (position gate). */
  positionGateStartIdx: number;
}

/**
 * File read deduplication for the tool message at `i`. FORWARD dedup: when a
 * file is re-read and its content is UNCHANGED, the NEW read is stubbed — the
 * replacement is append-only, so the cached prefix up to the first read stays
 * byte-stable. When the content CHANGED the OLD read is stubbed (the latest
 * version is the one the model needs). Returns false when the call's arguments
 * do not parse, so the caller skips the rest of that message's aging.
 */
export function dedupeFileRead(
  pass: AgingPass,
  fileReadMap: Map<string, { index: number; hash: number }>,
  call: { function: { name: string; arguments: string } },
  i: number
): boolean {
  const { messages, semanticAges, replacements, activeWriteWindow } = pass;
  const msg = messages[i]!;
  const age = semanticAges[i] ?? 0;
  const canReplaceAtIndex = (idx: number) => idx >= pass.positionGateStartIdx;
  const parsed = parseToolArgumentsStrict(call.function.arguments, {
    toolName: call.function.name
  });
  if (!parsed.ok) return false;
  const parsedArgs = parsed.args;
  const pathValue = parsedArgs.path;
  const path = typeof pathValue === "string" && pathValue.trim() ? pathValue.trim() : undefined;
  // Windows of one file are different reads — only the same window
  // is a duplicate or an older version.
  const readKey = readIdentity("workspace_read", parsedArgs);
  if (!path || !readKey || typeof msg.content !== "string" || msg.content.length <= 500) {
    return true;
  }
  const currentHash = simpleStringHash(msg.content);
  const prev = fileReadMap.get(readKey);
  if (!prev) {
    fileReadMap.set(readKey, { index: i, hash: currentHash });
  } else if (currentHash === prev.hash) {
    // Content unchanged — stub the NEW (later) read, keep the old one cached.
    // Fresh-work floor: in an active write window a young duplicate read
    // stays full — losing it mid-build forces immediate re-reads.
    // No message NUMBER: nothing is numbered in any rendering, so a pointer
    // would lead nowhere while the content is gone.
    if (canReplaceAtIndex(i) && (!activeWriteWindow || age > READ_DEDUP_MIN_AGE)) {
      replacements.set(i, agedReadStub(path));
    }
  } else {
    // Content changed — stub the OLD read, keep the fresh version.
    const prevMsg = messages[prev.index]!;
    if (
      (!activeWriteWindow || (semanticAges[prev.index] ?? 0) > READ_DEDUP_MIN_AGE) &&
      canReplaceAtIndex(prev.index) &&
      !replacements.has(prev.index) &&
      typeof prevMsg.content === "string"
    ) {
      replacements.set(
        prev.index,
        `[Older version of ${path} pruned — the file was modified; a newer read of it appears later in this conversation. workspace_read it again if you need the exact current bytes.]`
      );
    }
    fileReadMap.set(readKey, { index: i, hash: currentHash });
  }
  return true;
}

/**
 * Large result pruning (aging) for the message at `i`. Fresh-work floor: in an
 * active write window the age limit loosens — a big read younger than the
 * floor stays full because the build is about to edit against it.
 */
export function pruneLargeResult(pass: AgingPass, largeResultLimit: number, i: number): void {
  const msg = pass.messages[i]!;
  const effectiveLargeResultAge = pass.activeWriteWindow
    ? ACTIVE_WRITE_LARGE_RESULT_AGE_FLOOR
    : LARGE_RESULT_AGE_LIMIT;
  if (
    (pass.semanticAges[i] ?? 0) > effectiveLargeResultAge &&
    msg.role === "tool" &&
    typeof msg.content === "string" &&
    msg.content.length > largeResultLimit &&
    skillBodiesIn(msg.content).length === 0 &&
    i >= pass.positionGateStartIdx &&
    !pass.replacements.has(i)
  ) {
    pass.replacements.set(
      i,
      `[Tool output (${msg.content.length} chars) pruned to save context. Use tool again if needed.]`
    );
  }
}
