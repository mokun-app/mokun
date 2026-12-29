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
  submit(text: string): Promise<unknown>;
}

export class Draft {
  files: DraftFile[] = [];
  editing: DraftEdit | null = null;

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
