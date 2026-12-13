/**
 * Pure display policy for the user-message document chip — Swift
 * `AttachedDocumentChip` (`AttachmentRows.swift`): extension → glyph,
 * `chars` → "Nk chars read" subtitle, middle-truncated filename.
 */

/** Phosphor ids standing in for Swift's filled SF document symbols. */
import { uiText } from "../../i18n/ui-text.js";

export function documentChipIcon(filename: string): string {
  const dot = filename.lastIndexOf(".");
  const ext = dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
  switch (ext) {
    case "ppt":
    case "pptx":
    case "odp":
      return "presentation-chart";
    case "xls":
    case "xlsx":
    case "ods":
    case "csv":
    case "tsv":
      return "table";
    case "epub":
      return "book-open";
    default:
      // pdf / doc / docx / odt / rtf and unknown documents.
      return "file-text";
  }
}

/** Swift `AttachedDocumentChip.subtitle`. */
export function documentChipSubtitle(chars: number | undefined): string {
  if (chars === undefined || !(chars > 0)) return uiText("chat.documents.attachedDocument");
  if (chars >= 1000)
    return uiText("chat.documents.kCharsRead", { thousands: Math.floor(chars / 1000) });
  return uiText("chat.documents.charsRead", { count: Math.floor(chars) });
}

/**
 * Swift `.lineLimit(1).truncationMode(.middle)` inside a 160 pt column. CSS
 * has no middle truncation, so the name is cut by character budget (12 pt
 * semibold chrome ≈ 7 px/char → 22 chars) keeping the extension visible.
 */
export function middleTruncate(text: string, maxChars = 22): string {
  const chars = [...text];
  if (chars.length <= maxChars) return text;
  const keep = maxChars - 1;
  const head = Math.ceil(keep / 2);
  const tail = keep - head;
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
}
