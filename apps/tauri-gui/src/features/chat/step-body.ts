/**
 * What a rail step shows when expanded, resolved from its tool message. Pure:
 * a step with no body has no disclosure. Pictures come from `detail.images`
 * only (the runtime backfills restored chats).
 */

import { railRowSays } from "../../domain/rail-row-facts.js";
import type { ChatMessage, ChatStepView, StepDetailView } from "../../domain/presentation.js";

export interface StepBody {
  messageId: string | null;
  detail: StepDetailView | undefined;
  /** Tool message of a step that changed lines; its diff is inline or fetched on open. */
  diffMessage: ChatMessage | null;
  images: string[];
}

export function resolveStepBody(step: ChatStepView, message: ChatMessage | null): StepBody | null {
  const detail = message?.presentation?.detail;
  const images = detail?.images ?? [];
  // The light wire strips `presentation.diff`; a step that changed lines has one to fetch.
  const changedLines = (step.additions ?? 0) > 0 || (step.deletions ?? 0) > 0;
  const diffMessage = message && (message.presentation?.diff || changedLines) ? message : null;
  const hasBody =
    Boolean(detail?.facts?.length) ||
    Boolean(detail?.checks?.length) ||
    Boolean(detail?.list) ||
    Boolean(detail?.findings) ||
    Boolean(detail?.output?.preview.trim()) ||
    Boolean(detail?.failure?.trim()) ||
    images.length > 0 ||
    diffMessage !== null;
  if (!hasBody) return null;
  return {
    messageId: message?.id ?? null,
    detail,
    diffMessage,
    images
  };
}

/** What one chip opens to: each member step's own body, a running one's live state. */
export interface RowBody {
  bodies: StepBody[];
}

/**
 * A running step opens to the pages it has read, or to its shell command and what
 * the tool printed so far (`liveOutput`), in the blocks a finished step uses.
 */
function runningStepBody(step: ChatStepView): StepBody | null {
  const printed = step.liveOutput ?? "";
  const command = step.toolName?.startsWith("shell_")
    ? step.command?.replace(/^\$\s+/, "").trim()
    : undefined;
  const list = step.detail?.list;
  if (!command && !printed) {
    return list ? { messageId: null, detail: { list }, diffMessage: null, images: [] } : null;
  }
  const output = { preview: printed, truncated: false, ...(command ? { command } : {}) };
  return { messageId: null, detail: { output }, diffMessage: null, images: [] };
}

export function resolveRowBody(
  members: readonly ChatStepView[],
  messageFor: (toolCallId: string) => ChatMessage | null
): RowBody | null {
  const bodies = members.flatMap((step) => {
    const running = step.phase === "running" || step.phase === "pending";
    const body = running
      ? runningStepBody(step)
      : resolveStepBody(step, step.toolCallId ? messageFor(step.toolCallId) : null);
    return body ? [body] : [];
  });
  return bodies.length > 0 ? { bodies } : null;
}

/**
 * The failure's own first line: the row says what really went wrong. A run whose
 * failed check says why carries no failure text: that check's reason is the
 * line, after its label unless the label is code.
 */
export function failureHeadline(body: StepBody | null): string | null {
  const line = body?.detail?.failure?.split("\n", 1)[0]?.trim();
  if (line) return line;
  const check = body?.detail?.checks?.find((item) => !item.passed && item.note?.trim());
  if (!check?.note) return null;
  return check.code ? check.note : `${check.label}: ${check.note}`;
}

/**
 * The one-line detail of a finished row: the written file's name, else the
 * runtime's own subtitle / summary when it adds something to the title, else
 * the web query. A shell command is never the detail: the row's program chip
 * says what ran and the opened row holds the command.
 */
export function finishedRowDetail(step: ChatStepView, message: ChatMessage | null): string | null {
  if (step.icon === "write" && step.targetPath) {
    const name = step.targetPath.split(/[\\/]/).pop();
    if (name) return name;
  }
  for (const candidate of [step.subtitle, step.summary]) {
    const text = candidate?.trim();
    if (text && !railRowSays(step.title, text) && !text.startsWith("$")) return text;
  }
  const query = message?.presentation?.query?.trim();
  return query && (message?.citations?.length ?? 0) > 0 ? query : null;
}

const URL_OR_HOST =
  /^(?:[a-z][a-z0-9+.-]*:\/\/\S+|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/\S*)?)$/i;

/**
 * Whether a call's detail is code: every step it stands for names a file (`targetPath`), or the
 * detail parses as a URL / host. Drawn monospace where the transcript is a code project's.
 */
export function detailIsCode(steps: readonly ChatStepView[], detail: string): boolean {
  return (
    (steps.length > 0 && steps.every((step) => Boolean(step.targetPath))) ||
    URL_OR_HOST.test(detail.trim())
  );
}
