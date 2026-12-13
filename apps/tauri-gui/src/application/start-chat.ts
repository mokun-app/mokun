/**
 * Starting a chat from a screen that has none (a project's home, the Code
 * start view). What was typed, picked and staged there is held in a
 * `StartRequest` and applied to the new chat in one order: create and focus
 * the chat, set the model and thinking pick (the runtime applies those to the
 * focused chat, so they cannot be set earlier), upload the staged files into
 * it, send the first message with their ids.
 */

import type { ComposerCommandView } from "../domain/composer-commands.js";
import { uiText } from "../i18n/ui-text.js";
import type { NativeAttachmentGrant } from "./attachment-controller.js";

/** A file picked on a start screen: its bytes (browser) or its native grant, uploaded once a chat exists. */
export interface StagedAttachment {
  id: string;
  label: string;
  file?: File;
  grant?: NativeAttachmentGrant;
}

/** Only what the user changed on the start screen; absent means the app's current setting stays. */
export interface StartChoice {
  model?: { id: string; provider?: string | undefined };
  thinking?: string;
}

export interface StartSendOptions {
  commandHint?: ComposerCommandView;
  chatMcpServers?: string[];
}

export interface StartRequest {
  text: string;
  options?: StartSendOptions | undefined;
  choice?: StartChoice | undefined;
  staged: StagedAttachment[];
}

export interface StartChatPort {
  createSession: () => Promise<void>;
  selectModel: (model: string, provider?: string) => Promise<void>;
  setThinkingMode: (mode: string) => Promise<void>;
  /** Uploads into the focused chat; the reason it failed, null when all are admitted. */
  attachStaged: (items: readonly StagedAttachment[]) => Promise<string | null>;
  send: (
    text: string,
    options?: StartSendOptions
  ) => Promise<{ ok: boolean; reason?: string | undefined }>;
  /** Keeps staged uploads alive across the focus switch the new chat causes. */
  hold: <T>(run: () => Promise<T>) => Promise<T>;
}

/** Rejects with the reason when the chat could not be started as asked. */
export function runStart(port: StartChatPort, request: StartRequest): Promise<void> {
  return port.hold(async () => {
    await port.createSession();
    const { choice } = request;
    if (choice?.model) await port.selectModel(choice.model.id, choice.model.provider);
    if (choice?.thinking) await port.setThinkingMode(choice.thinking);
    if (request.staged.length > 0) {
      const failure = await port.attachStaged(request.staged);
      if (failure) throw new Error(failure);
    }
    const sent = await port.send(request.text, request.options);
    if (!sent.ok) throw new Error(sent.reason ?? uiText("app.domain.chat.sendRejected"));
  });
}
