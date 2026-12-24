import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { ImageAttachment } from "../../../image/types.js";

/**
 * The images sent with one user message. They are injected only into the
 * message they were sent with, never into a later (steered) user message.
 */
export class PendingAttachments {
  attachments: ImageAttachment[] = [];
  /** `"next_user"`: attachments were added before their message; the next user message added becomes the anchor. */
  private anchor: ProviderMessage | "next_user" | undefined;

  get isEmpty(): boolean {
    return this.attachments.length === 0;
  }

  /** The anchor message once one exists; `undefined` while it is still awaited. */
  get anchorMessage(): ProviderMessage | undefined {
    return typeof this.anchor === "object" ? this.anchor : undefined;
  }

  set(attachments: ImageAttachment[], lastMessage: ProviderMessage | undefined): void {
    this.attachments = [...attachments];
    this.anchor = lastMessage?.role === "user" ? lastMessage : "next_user";
  }

  clear(): void {
    this.attachments = [];
    this.anchor = undefined;
  }

  noteAdded(message: ProviderMessage): void {
    if (this.anchor === "next_user" && message.role === "user") this.anchor = message;
  }
}
