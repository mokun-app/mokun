/**
 * Shared submit/execute entry — history restore, trace id, run-controls, user message.
 */

import { randomUUID } from "node:crypto";

import type { ImageAttachment } from "../../image/types.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { OrchestratorStatus } from "./types.js";
import type { SubmitInputHost } from "./host-submit-input-state.js";
import { beginRunControls, type RunControlHost } from "./run-controls.js";
import {
  commitDocumentContextToHistory,
  isDocumentContextPayload
} from "../document-attachment-context.js";
import { SKILL_ARGUMENTS_SENTINEL } from "../../skills/skill-arguments.js";
import { COMPOSER_COMMAND_SENTINEL } from "../commands.js";
import { isSkillBodyContext } from "../../skills/skill-history.js";

/**
 * What the user invoked for this submit — a slash/palette command and a skill's
 * `$ARGUMENTS` binding. User evidence: committed to history in the user's voice.
 */
const USER_INVOCATION_SENTINELS = [COMPOSER_COMMAND_SENTINEL, SKILL_ARGUMENTS_SENTINEL] as const;

export function isUserInvocationContext(text: string): boolean {
  const head = text.trimStart();
  return USER_INVOCATION_SENTINELS.some((sentinel) => head.startsWith(sentinel));
}

export type RunEntryHost = RunControlHost &
  SubmitInputHost<"beginTrace"> & {
    setStatus(status: OrchestratorStatus): void;
  };

export function assertReadyForRun(status: OrchestratorStatus): void {
  if (status === "thinking" || status === "running") {
    throw new Error(`execute() called while a run is active (status: ${status})`);
  }
}

export function beginTraceSubmit(
  host: SubmitInputHost<"beginTrace">,
  attachments?: ImageAttachment[]
): void {
  host.submitInput.beginTrace(randomUUID(), attachments);
}

export function beginUserMessageRun(
  host: RunEntryHost,
  message: string,
  attachments: ImageAttachment[] | undefined,
  contextMessages: ProviderMessage[]
): void {
  host.history.restoreShrunkPayloadHistory();
  beginTraceSubmit(host, attachments);
  host.setStatus("thinking");
  beginRunControls(host, commitUserEvidence(host.history, contextMessages));
  host.history.clearPendingAttachments();
  host.history.addMessage({ role: "user", content: message });
  // After the message: it is the anchor the images are injected into.
  if (attachments && attachments.length > 0) host.history.addAttachments(attachments);
}

/**
 * A submit stopped before its run started: what the user sent still enters
 * history, in the order a run would have written it. Nothing else of the run
 * (trace, status, run controls) begins.
 */
export function recordUnrunSubmit(
  history: RunEntryHost["history"],
  message: ProviderMessage["content"],
  contextMessages: ProviderMessage[]
): void {
  history.restoreShrunkPayloadHistory();
  commitUserEvidence(history, contextMessages);
  history.addMessage({ role: "user", ...(message !== undefined ? { content: message } : {}) });
}

/** Commits the user's own context to history; returns the rest, which rides the tail. */
function commitUserEvidence(
  history: RunEntryHost["history"],
  contextMessages: ProviderMessage[]
): ProviderMessage[] {
  // User evidence is committed to history (its aging-policy home) instead of
  // the ephemeral tail, where the 2 kB clamp silently defers ~24 kB document
  // bodies (PDFs would survive only as the first-page vision preview, .docx
  // text would never arrive), and where the user's slash command and a skill's
  // `$ARGUMENTS` binding would be demoted to suppressible notes or vanish on
  // the next submit. A skill body is committed once per skill, where it was
  // first needed. Everything else keeps riding the tail; the compact
  // [ATTACHMENT_EVIDENCE] manifest stays tail-side too.
  const tailContextMessages: ProviderMessage[] = [];
  for (const contextMessage of contextMessages) {
    const text = typeof contextMessage.content === "string" ? contextMessage.content : "";
    if (isDocumentContextPayload(text)) {
      commitDocumentContextToHistory(contextMessage, history);
    } else if (isSkillBodyContext(text)) {
      history.addSkillBodyOnce(text);
    } else if (isUserInvocationContext(text)) {
      // Not deduped: each invocation supersedes the previous one, so re-invoking
      // with earlier arguments must land again as the newest.
      history.addMessage({ role: "user", content: text });
    } else {
      tailContextMessages.push(contextMessage);
    }
  }
  return tailContextMessages;
}
