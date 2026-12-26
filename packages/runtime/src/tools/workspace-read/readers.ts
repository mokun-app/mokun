import { createReadStream } from "node:fs";

export interface ReadRangeResult {
  content: string;
  lineCount: number;
  totalLines: number;
  truncatedByBytes: boolean;
  /**
   * False when the reader stopped at its window without scanning the rest of
   * the file: `totalLines` is then only the lines passed so far.
   */
  totalLinesExact: boolean;
  /** True when one or more source lines were clipped for display (not on disk). */
  truncatedLongLines?: boolean;
}

// Stated to the model in the archived-output note (`tool-result-archive.ts`).
// @provenance contract
export const MAX_LINE_LENGTH = 2000;

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function clipDisplayLine(line: string): { line: string; clipped: boolean } {
  if (line.length <= MAX_LINE_LENGTH) return { line, clipped: false };
  // Clip without injecting fake source text — models paste read output into
  // workspace_replace old_string and would otherwise match the truncation marker.
  return { line: line.slice(0, MAX_LINE_LENGTH), clipped: true };
}

/** Fast path reader for small files (< 10MB). */
export function readRangeFast(
  raw: string,
  offset: number,
  maxLines: number | undefined,
  truncateAtBytes: number | undefined
): ReadRangeResult {
  const endLine = maxLines !== undefined ? offset + maxLines : Infinity;
  const text = stripBom(raw);

  const selectedLines: string[] = [];
  let lineIndex = 0;
  let startPos = 0;
  let newlinePos: number;
  let selectedBytes = 0;
  let truncatedByBytes = false;
  let truncatedLongLines = false;

  function tryPush(line: string): boolean {
    if (truncateAtBytes !== undefined) {
      const sep = selectedLines.length > 0 ? 1 : 0;
      const nextBytes = selectedBytes + sep + Buffer.byteLength(line);
      if (nextBytes > truncateAtBytes) {
        truncatedByBytes = true;
        return false;
      }
      selectedBytes = nextBytes;
    }
    selectedLines.push(line);
    return true;
  }

  while ((newlinePos = text.indexOf("\n", startPos)) !== -1) {
    if (lineIndex >= offset && lineIndex < endLine && !truncatedByBytes) {
      const clipped = clipDisplayLine(text.slice(startPos, newlinePos));
      if (clipped.clipped) truncatedLongLines = true;
      tryPush(clipped.line);
    }
    lineIndex++;
    startPos = newlinePos + 1;
  }

  // A final newline ends the last line; what follows it is no line of its own.
  if (startPos < text.length || lineIndex === 0) {
    if (lineIndex >= offset && lineIndex < endLine && !truncatedByBytes) {
      const clipped = clipDisplayLine(text.slice(startPos));
      if (clipped.clipped) truncatedLongLines = true;
      tryPush(clipped.line);
    }
    lineIndex++;
  }

  return {
    content: selectedLines.join("\n"),
    lineCount: selectedLines.length,
    totalLines: lineIndex,
    truncatedByBytes,
    totalLinesExact: true,
    truncatedLongLines
  };
}

/**
 * Streaming reader for large files. A line is assembled across chunks (only its
 * first `MAX_LINE_LENGTH` characters are kept), the stream is destroyed as soon
 * as the window is full, and a total is claimed only when the file was scanned
 * to its end.
 */
export function readRangeStreaming(
  filePath: string,
  offset: number,
  maxLines: number | undefined,
  maxBytes: number | undefined
): Promise<ReadRangeResult> {
  return new Promise((resolve, reject) => {
    const endLine = maxLines !== undefined ? offset + maxLines : Infinity;
    const stream = createReadStream(filePath, { encoding: "utf8" });
    const selected: string[] = [];
    let lineIndex = 0;
    let head = "";
    let selectedBytes = 0;
    let truncatedByBytes = false;
    let truncatedLongLines = false;
    let done = false;
    let atStart = true;

    function finish(exact: boolean): void {
      if (done) return;
      done = true;
      if (!exact) stream.destroy();
      resolve({
        content: selected.join("\n"),
        lineCount: selected.length,
        totalLines: lineIndex,
        truncatedByBytes,
        totalLinesExact: exact,
        truncatedLongLines
      });
    }

    /** Settle the assembled line; false when the window cannot take it. */
    function completeLine(): boolean {
      if (lineIndex >= offset) {
        if (lineIndex >= endLine) return false;
        const clipped = clipDisplayLine(head);
        if (clipped.clipped) truncatedLongLines = true;
        const sep = selected.length > 0 ? 1 : 0;
        const nextBytes = selectedBytes + sep + Buffer.byteLength(clipped.line);
        if (maxBytes !== undefined && nextBytes > maxBytes) {
          truncatedByBytes = true;
          return false;
        }
        selectedBytes = nextBytes;
        selected.push(clipped.line);
      }
      lineIndex++;
      head = "";
      return true;
    }

    function appendHead(piece: string): void {
      if (head.length <= MAX_LINE_LENGTH) head += piece.slice(0, MAX_LINE_LENGTH + 1 - head.length);
    }

    stream.on("data", (rawChunk: string | Buffer) => {
      if (done) return;
      let text = typeof rawChunk === "string" ? rawChunk : rawChunk.toString("utf8");
      if (atStart) {
        atStart = false;
        text = stripBom(text);
      }
      let start = 0;
      for (let nl = text.indexOf("\n"); nl !== -1; nl = text.indexOf("\n", start)) {
        appendHead(text.slice(start, nl));
        start = nl + 1;
        if (!completeLine() || lineIndex >= endLine) return finish(false);
      }
      appendHead(text.slice(start));
    });

    stream.on("end", () => finish((lineIndex > 0 && head === "") || completeLine()));
    stream.on("error", (err) => {
      if (!done) reject(err);
    });
  });
}
