import type { DocumentAttachmentContext, ReadmitFailure } from "../attachments/attachment-types.js";
import type { PullRequestNews, SessionMessageOrigin } from "../contracts/store-message.js";
import type { SubmitUntrustedInput } from "../contracts/untrusted-input.js";
import type { ImageAttachment } from "../image/types.js";
import type { ComposerCommandHint } from "../contracts/composer-command-hint.js";

export interface SendComposerOptions {
  isResume?: boolean;
  imageAttachments?: ImageAttachment[];
  documentAttachments?: DocumentAttachmentContext[];
  commandHint?: ComposerCommandHint;
  /** MCP server ids enabled for this message (overrides settings). */
  chatMcpServers?: string[];
  /** Language-free /goal pin (composer chip / IPC). */
  goal?: boolean;
  /** Attachments that could not be (re)admitted — surfaced to the model, never dropped. */
  attachmentFailures?: ReadmitFailure[];
  /** Another conversation sent this message (`agent/session/session-messages.ts`). */
  fromSession?: SessionMessageOrigin;
  /** The runtime asks: news on the pull request this chat looks after (`agent/pull-request-care`). */
  pullRequestNews?: PullRequestNews;
  /** Outside content the starter declares (an agent run's folder files / external text): noted untrusted. */
  untrustedInput?: SubmitUntrustedInput;
}
