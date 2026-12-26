/**
 * The reasoning channel of one streamed response: an append-only ring buffer
 * with absolute offsets that survive the cap.
 */

export class ReasoningBuffer {
  // Safety cap only. `reasoning_content` is replayed verbatim to providers that
  // require it (DeepSeek thinking + tools: "must be fully passed back"), so it
  // must never be trimmed at a size a real response reaches — `max_tokens`
  // already bounds one response far below this. Past the cap (a runaway host
  // ignoring max_tokens) the LAST chars are kept.
  // @provenance cap
  private static readonly MAX_REASONING = 4 * 1024 * 1024;

  // Ring-buffer: append chunks, trim from head when over cap, join on read.
  // Avoids the O(n) slice(-MAX_REASONING) on every chunk once the cap is hit.
  private _reasoningChunks: string[] = [];
  private _reasoningSize = 0;
  /** Chars dropped from the head by the cap — keeps absolute offsets valid. */
  private _reasoningDropped = 0;
  // Joined view, extended with only the chunks appended since the last read.
  private _reasoningJoined: string | null = null;
  private _reasoningJoinedChunks = 0;

  get content(): string {
    if (this._reasoningJoined === null) {
      this._reasoningJoined = this._reasoningChunks.join("");
    } else if (this._reasoningJoinedChunks < this._reasoningChunks.length) {
      this._reasoningJoined += this._reasoningChunks.slice(this._reasoningJoinedChunks).join("");
    }
    this._reasoningJoinedChunks = this._reasoningChunks.length;
    return this._reasoningJoined;
  }

  /** Swap the whole reasoning body (reset / post-stream extraction). */
  replace(text: string): void {
    this._reasoningChunks = text ? [text] : [];
    this._reasoningSize = text.length;
    this._reasoningDropped = 0;
    this._reasoningJoined = null;
    this._reasoningJoinedChunks = 0;
  }

  /** Byte size of accumulated reasoning — O(1), no join. */
  get size(): number {
    return this._reasoningSize;
  }

  /** Chars ever appended this turn, including any the cap dropped — O(1). */
  get appendedChars(): number {
    return this._reasoningDropped + this._reasoningSize;
  }

  /**
   * Reasoning appended at or after absolute offset `from` (see
   * {@link appendedChars}). Walks chunks from the tail, so the cost is
   * O(new text), not O(total). Text the cap already dropped is gone.
   */
  since(from: number): string {
    let start = this.appendedChars;
    if (from >= start) return "";
    let index = this._reasoningChunks.length;
    while (index > 0 && start > from) {
      index -= 1;
      start -= this._reasoningChunks[index]!.length;
    }
    const text = this._reasoningChunks.slice(index).join("");
    return start < from ? text.slice(from - start) : text;
  }

  append(reasoning: string): void {
    this._reasoningChunks.push(reasoning);
    this._reasoningSize += reasoning.length;
    // Trim oldest chunks until we're back under the cap.
    while (
      this._reasoningSize > ReasoningBuffer.MAX_REASONING &&
      this._reasoningChunks.length > 0
    ) {
      const dropped = this._reasoningChunks.shift()!.length;
      this._reasoningSize -= dropped;
      this._reasoningDropped += dropped;
      if (this._reasoningJoined !== null && this._reasoningJoinedChunks > 0) {
        // Keep the joined view incremental past the cap: drop the head chunk
        // from it instead of re-joining the whole buffer on the next read.
        this._reasoningJoined = this._reasoningJoined.slice(dropped);
        this._reasoningJoinedChunks -= 1;
      } else {
        this._reasoningJoined = null;
        this._reasoningJoinedChunks = 0;
      }
    }
  }
}
