import { stat } from "node:fs/promises";
import { classifyJson, prepareJsonDocumentWrite } from "../../agent/dialect/json-document.js";

const JSON_FILE_RE = /\.json$/i;

/**
 * The text that reaches disk, plus every way it differs from what the caller
 * sent. Valid JSON and JSONC are stored as sent. Invalid JSON is repaired only
 * for a whole-file write (`before` undefined) or an edit that broke a file
 * that was strict JSON; an edit never reshapes a file that was not.
 */
export function prepareWriteContent(
  relativePath: string,
  content: string,
  before?: string
): {
  content: string;
  storedDiffers: string[];
} {
  const storedDiffers: string[] = [];
  if (!JSON_FILE_RE.test(relativePath)) return { content, storedDiffers };
  if (before !== undefined && before.trim() !== "" && classifyJson(before).kind !== "strict") {
    return { content, storedDiffers };
  }
  const prepared = prepareJsonDocumentWrite(content);
  if (!prepared.repaired) return { content, storedDiffers };
  storedDiffers.push(prepared.note ?? "JSON was invalid and repaired");
  return { content: prepared.content, storedDiffers };
}

/** The result field naming how the stored text differs from the sent text. */
export function storedDiffersField(storedDiffers: string[]): { stored_differs?: string[] } {
  return storedDiffers.length > 0 ? { stored_differs: storedDiffers } : {};
}

export async function assertTargetIsWritableFile(
  absPath: string,
  relativePath: string
): Promise<void> {
  try {
    const fileStat = await stat(absPath);
    if (fileStat.isDirectory()) {
      throw new Error(
        `Safety Guard: "${relativePath}" is a directory, not a file. ` +
          "A folder exists at this path (often from a failed write or extension-less artifact path). " +
          "Remove the directory or pick a file path with an extension, then use workspace_create."
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}

export function normalizeForDuplicateDetection(content: string): string {
  return content.replace(/\r\n/g, "\n").trim();
}
