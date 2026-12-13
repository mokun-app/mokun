/**
 * Hash-anchored line protocol for stable edit targeting.
 * Adapted from Dirac's line-hashing utilities.
 */

export const ANCHOR_DELIMITER = "§";

/** Stable one-liner so anchored reads cannot be mistaken for disk bytes. */
export const HASHLINE_READ_DISCLOSURE =
  '[hash-line] Word§ prefixes are Mokun edit markers, not file bytes. They are stripped from all edit/search arguments and do not make duplicate lines unique — use a unique span or replace_all. include_anchors:false turns them off. "Word" stands for each line\'s own tag; an edit anchor is that tag, §, then the line text (e.g. Kernel§<!DOCTYPE html>), or the unique line text alone.';

/** Repeat at the end so a long read that scrolled the header still discloses the chrome. */
export const HASHLINE_FOOTER_DISCLOSURE =
  "[hash-line] § markers above are edit chrome, not file bytes — include_anchors:false removes them.";

/** Wrap an anchored body so the marker disclosure survives header scroll on long reads. */
export function withHashlineDisclosure(body: string): string {
  return `${HASHLINE_READ_DISCLOSURE}\n${body}\n${HASHLINE_FOOTER_DISCLOSURE}`;
}

export function getDelimiter(): string {
  return ANCHOR_DELIMITER;
}

function stripAnchorPrefix(line: string, offset = 0): string {
  const delimiterIndex = line.indexOf(ANCHOR_DELIMITER, offset);
  if (delimiterIndex === -1) return line;

  const prefix = line.substring(offset, delimiterIndex);
  if (!/^[A-Z][a-zA-Z]*$/.test(prefix)) return line;

  return line.substring(0, offset) + line.substring(delimiterIndex + ANCHOR_DELIMITER.length);
}

export function stripHashes(content: string): string {
  if (!content) return "";
  return content
    .split("\n")
    .map((line) => stripAnchorPrefix(line))
    .join("\n");
}

/** Strip Word§ from numbered `workspace_read` lines (`N: Word§content`). */
export function stripHashesFromNumberedRead(content: string): string {
  if (!content) return "";
  return content
    .split("\n")
    .map((line) => {
      const match = /^(\d+:\s?)/.exec(line);
      const numberedPrefix = match?.[1];
      if (numberedPrefix) {
        return numberedPrefix + stripAnchorPrefix(line.slice(numberedPrefix.length));
      }
      return line;
    })
    .join("\n");
}

export function splitAnchor(rawAnchor: string): { anchor: string; content: string } {
  const delimiterIndex = rawAnchor.indexOf(ANCHOR_DELIMITER);
  if (delimiterIndex === -1) {
    return { anchor: rawAnchor.trim(), content: "" };
  }
  return {
    anchor: rawAnchor.substring(0, delimiterIndex).trim(),
    content: rawAnchor.substring(delimiterIndex + ANCHOR_DELIMITER.length)
  };
}

export function formatLineWithHash(content: string, anchor: string): string {
  return `${anchor}${ANCHOR_DELIMITER}${content}`;
}

/** Format a line for model output — reveal anchor prefix only when requested. */
export function formatLineForModel(
  content: string,
  anchor: string,
  revealAnchors: boolean
): string {
  if (revealAnchors && anchor) {
    return formatLineWithHash(content, anchor);
  }
  return content;
}
