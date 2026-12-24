/**
 * Submits whose transcript row exists but whose run has not started.
 *
 * A Stop (or a newer send) can end such a submit at any of its waits. A kept
 * orchestrator is never re-seeded from the store, so its history takes the
 * message here: by the submit itself where it gives up, or by the next submit
 * before that one writes anything. History stays append-only and in transcript
 * order.
 */

import type { ImageAttachment } from "../../image/types.js";
import { buildMultimodalPayload } from "../../image/image-payload-builder.js";
import { DEFAULT_IMAGE_BUDGET_POLICY } from "../../image/types.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { AgentStore } from "../store/agent-store.js";
import { COMPOSER_COMMAND_SENTINEL } from "../commands.js";
import { recordUnrunSubmit } from "../orchestrator/orchestrator-run-entry.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { seedSubmitUntrustedInput } from "./send-composer-seed.js";
import type { OrchestratorTurnInput } from "./send-composer-turn-input.js";

export type UnsentSubmit = Pick<
  OrchestratorTurnInput,
  | "epoch"
  | "modelText"
  | "imageAttachments"
  | "commandContext"
  | "documentContext"
  | "skillArgumentBinding"
  | "attachmentUntrustedContents"
  | "attachmentSourcePaths"
  | "sessionMessageText"
  | "untrustedInput"
> & { sessionId: string; userRowId: string };

type Held = UnsentSubmit & { content: Promise<ProviderMessage["content"]> };

type UnsentHost = Pick<SendComposerHost, "deps" | "store" | "getSessionOrchestrator">;

/** Per conversation store: what is held, and the tail of the writes in progress. */
const unsent = new WeakMap<AgentStore, { held: Held[]; writing: Promise<void> }>();

function unsentOf(store: AgentStore): { held: Held[]; writing: Promise<void> } {
  let entry = unsent.get(store);
  if (!entry) {
    entry = { held: [], writing: Promise.resolve() };
    unsent.set(store, entry);
  }
  return entry;
}

/** A user-invoked command speaks in the user's voice (never collapsed into turn control). */
export function commandContextMessage(content: string): ProviderMessage {
  return {
    role: content.trimStart().startsWith(COMPOSER_COMMAND_SENTINEL) ? "user" : "system",
    content
  };
}

/** The message as a run would serve it; read now, the pixels may be released later. */
async function messageContentOf(
  text: string,
  images: ImageAttachment[],
  host: Pick<SendComposerHost, "deps">
): Promise<ProviderMessage["content"]> {
  if (images.length === 0) return text;
  try {
    const { payload } = await buildMultimodalPayload({
      text,
      attachments: images,
      policy: host.deps.getImagePolicy?.() ?? DEFAULT_IMAGE_BUDGET_POLICY
    });
    return payload?.content ?? text;
  } catch (error) {
    noteSuppressedError("send-composer-unsent.images", error, "best-effort");
    return text;
  }
}

/** Held from the moment the row shows until the run takes the message. */
export function holdUnsentSubmit(
  host: Pick<SendComposerHost, "deps" | "store">,
  submit: UnsentSubmit
): void {
  unsentOf(host.store).held.push({
    ...submit,
    content: messageContentOf(submit.modelText, submit.imageAttachments, host)
  });
}

/** The run writes this message itself. */
export function releaseUnsentSubmit(store: AgentStore, userRowId: string | undefined): void {
  const entry = unsentOf(store);
  entry.held = entry.held.filter((submit) => submit.userRowId !== userRowId);
}

async function record(host: UnsentHost, submit: Held): Promise<void> {
  const content = await submit.content;
  const orchestrator = host.getSessionOrchestrator();
  // With no orchestrator of this conversation the next one seeds from the store.
  if (orchestrator?.sessionId !== submit.sessionId) return;
  await orchestrator.whenCancelledRunSettled();
  // Only while the row is there: a rewind may have removed it.
  const rows = host.store.getState().messages;
  if (!rows.some((message) => message.id === submit.userRowId)) return;
  seedSubmitUntrustedInput(orchestrator.untrustedContentLedger, submit, host.deps.workspaceRoot);
  const { commandContext, documentContext, skillArgumentBinding } = submit;
  recordUnrunSubmit(orchestrator.history, content, [
    ...(commandContext ? [commandContextMessage(commandContext)] : []),
    ...(documentContext ? [documentContext] : []),
    ...(skillArgumentBinding ? [{ role: "user" as const, content: skillArgumentBinding }] : [])
  ]);
}

/**
 * Writes every held submit admitted before `epoch` into the kept history, in
 * admission order. Each of them was stopped or superseded: it cannot run.
 */
export function keepUnsentSubmits(host: UnsentHost, epoch: number): Promise<void> {
  const entry = unsentOf(host.store);
  const due = entry.held.filter((submit) => submit.epoch < epoch);
  entry.held = entry.held.filter((submit) => submit.epoch >= epoch);
  // One writer at a time: a later caller returns only once earlier rows are in.
  entry.writing = due.reduce(
    (previous, submit) =>
      previous
        .then(() => record(host, submit))
        .catch((error: unknown) =>
          noteSuppressedError("send-composer-unsent.record", error, "best-effort")
        ),
    entry.writing
  );
  return entry.writing;
}
