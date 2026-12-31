/** What the next message carries beside its text. */

import type { DraftPicture } from "./ui/preview.js";

export interface DraftFile {
  id: string;
  filename: string;
  picture?: DraftPicture;
}

/** A text taken back into the prompt, and what sending it does. */
export interface DraftEdit {
  label: string;
  /** What stood in the prompt, which comes back afterwards. */
  before: string;
  /** Said once it was sent. */
  done?: string;
  /** What escape does, where the text is not an earlier one. */
  escape?: string;
  submit(text: string): Promise<unknown>;
  /** Runs when the edit is over, saved or not. */
  over?: () => void;
}

export class Draft {
  files: DraftFile[] = [];
  editing: DraftEdit | null = null;
  /** What waits in the chats that are not on screen. */
  private readonly parked = new Map<string, { text: string; files: DraftFile[] }>();

  /** Parks the draft of the chat that is left and returns the text of the one that opens. */
  swap(from: string, to: string, text: string): string {
    this.parked.set(from, { text, files: this.files });
    const next = this.parked.get(to);
    this.files = next?.files ?? [];
    return next?.text ?? "";
  }

  /** Leaves `text` for a chat that is not on screen yet. */
  leave(chat: string, text: string): void {
    this.parked.set(chat, { text, files: [] });
  }

  ids(): string[] {
    return this.files.map((file) => file.id);
  }

  /** The picture added last. */
  picture(): DraftPicture | undefined {
    return this.files.findLast((file) => file.picture)?.picture;
  }

  clear(): void {
    this.files = [];
    this.editing = null;
  }
}
