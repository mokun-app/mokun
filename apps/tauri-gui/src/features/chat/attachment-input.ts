/**
 * Pure readers for composer attachment gestures: clipboard paste, browser
 * (HTML5) file drops, drop-target hit testing and native rejection copy.
 * No upload policy here — sources are handed to the attachment controller.
 */

import { uiText } from "../../i18n/ui-text.js";

/** Names the folder and the control that lets Mokun read it. */
export const folderRejection = (name: string): string =>
  uiText("chat.attachments.folderRejected", { name });

type ClipboardLike = Pick<DataTransfer, "files" | "getData" | "types">;
type DropLike = Pick<DataTransfer, "files" | "items">;

function fileList(files: FileList | null | undefined): File[] {
  if (!files) return [];
  const out: File[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files.item(index);
    if (file) out.push(file);
  }
  return out;
}

/**
 * Files to attach from a paste. Text of any length stays with the editor, and
 * a rich-text copy (text + HTML) whose file flavor is only a rendering of that
 * text is left alone too. Copied files / screenshots / browser images attach.
 */
export function clipboardAttachmentFiles(data: ClipboardLike | null): File[] {
  if (!data) return [];
  const files = fileList(data.files);
  const types = Array.from(data.types ?? []);
  const plain = types.includes("text/plain") ? data.getData("text/plain") : "";
  if (plain.trim().length > 0 && types.includes("text/html")) return [];
  return files;
}

/** Whether an HTML5 drag carries files (vs. text/links). */
export function dragCarriesFiles(
  types: ReadonlyArray<string> | DOMStringList | undefined
): boolean {
  if (!types) return false;
  return Array.from(types as ArrayLike<string>).includes("Files");
}

/** Split an HTML5 drop into attachable files and refused folder names. */
export function readDroppedFiles(data: DropLike | null): { files: File[]; folders: string[] } {
  if (!data) return { files: [], folders: [] };
  const files = fileList(data.files);
  const items = data.items ? Array.from(data.items) : [];
  const folders = new Set<string>();
  for (const item of items) {
    if (item.kind !== "file") continue;
    const entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
    if (entry?.isDirectory) folders.add(entry.name);
  }
  if (folders.size === 0) return { files, folders: [] };
  return {
    files: files.filter((file) => !folders.has(file.name)),
    folders: [...folders]
  };
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** CSS-pixel hit test; a hidden (0×0) target never accepts a drop. */
export function pointInsideRect(point: { x: number; y: number }, rect: RectLike): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  return (
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
  );
}

/** Native drop positions are physical pixels; the DOM measures CSS pixels. */
export function physicalToCss(
  point: { x: number; y: number },
  devicePixelRatio: number
): { x: number; y: number } {
  const ratio = devicePixelRatio > 0 ? devicePixelRatio : 1;
  return { x: point.x / ratio, y: point.y / ratio };
}

export function nativeRejectionReason(
  reason: "folder" | "unavailable" | "limit",
  name: string
): string {
  switch (reason) {
    case "folder":
      return folderRejection(name);
    case "limit":
      return uiText("chat.attachments.tooMany");
    default:
      return uiText("chat.attachments.unavailable");
  }
}
