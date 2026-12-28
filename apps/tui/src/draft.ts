/** What the next message carries beside its text. */

export interface DraftFile {
  id: string;
  filename: string;
}

/** A text taken back into the prompt, and what sending it does. */
export interface DraftEdit {
  label: string;
  submit(text: string): Promise<unknown>;
}

export class Draft {
  files: DraftFile[] = [];
  editing: DraftEdit | null = null;

  ids(): string[] {
    return this.files.map((file) => file.id);
  }

  clear(): void {
    this.files = [];
    this.editing = null;
  }
}
