/**
 * Full text of the thoughts of one turn. The rail step of a running thought
 * carries only a short head (`liveReasoningRailPreview`) so the live delta stays
 * cheap; the whole body streams on `streamingReasoning`. The tracker records
 * that body here and takes it when the thought finishes, so a thought sealed by
 * a tool or by answer text keeps its whole reasoning on the step.
 */
export class ThoughtEpisodes {
  private open = "";
  /** Cumulative stream the finished thoughts already took; the next one starts after it. */
  private sealed = "";

  record(full: string): void {
    this.open = full;
  }

  /**
   * What `full` (the cumulative stream) holds beyond the finished thoughts: the open thought's
   * own text, for the live field clients paint under the running step. Pure; seals nothing.
   */
  openBody(full: string): string {
    const { sealed } = this;
    return (sealed && full.startsWith(sealed) ? full.slice(sealed.length) : full).trimStart();
  }

  /** The open thought's own text (the stream minus finished thoughts), then closes it. */
  seal(): string {
    const { open, sealed } = this;
    if (!open) return "";
    this.sealed = open;
    this.open = "";
    return (sealed && open.startsWith(sealed) ? open.slice(sealed.length) : open).trim();
  }

  /**
   * Seals the open thought with the text a caller holds. `full` that extends what the stream
   * recorded (the call's cumulative reasoning) is taken as the stream, so the thought gets its
   * own text only. Anything else (a text that is not the stream, such as the open body alone)
   * leaves the boundary where it is and is shown as given.
   */
  sealWith(full?: string): string {
    if (full && full.startsWith(this.open || this.sealed)) {
      this.open = full;
      return this.seal();
    }
    const own = this.seal();
    return full?.trim() || own;
  }

  clear(): void {
    this.open = "";
    this.sealed = "";
  }
}
