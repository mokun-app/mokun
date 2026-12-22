/**
 * The wire of a picked image's edits and the file behind a replacement. The
 * client admits the file the user picked through the attachment plane
 * (`attach` → an id); `editDesignPage` `kind: "image"` names that id, and the
 * runtime copies the admitted bytes next to the page (`images/<name>`, written
 * by the user-write owner in `design-page-edit.ts`) before the page's `src`
 * points at it. Nothing is read from a path the client names.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { EDITABLE_ATTRIBUTES, DESIGN_IMAGE_FOLDER } from "../../design/design-edit-properties.js";
import { refuse, type DesignRefusal } from "../../design/design-error.js";
import type { AttributeEdit } from "../../design/design-image-edit.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { trimEnds, trimTrailing } from "../../utils/char-trim.js";

/** A replacement as the client sends it, before its file is staged. */
export interface ImageReplace {
  kind: "image";
  selector: string;
  attachmentId: string;
}

/** The image formats a page shows without a conversion. */
const WEB_IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/avif": ".avif"
};

/**
 * Longest name stem kept from the picked file's name.
 * @provenance cap
 */
const NAME_STEM_CHARS = 40;

export function parseImageReplace(raw: Record<string, unknown>): ImageReplace | null {
  return raw.kind === "image" &&
    typeof raw.selector === "string" &&
    typeof raw.attachmentId === "string" &&
    raw.attachmentId
    ? { kind: "image", selector: raw.selector, attachmentId: raw.attachmentId }
    : null;
}

export function parseAttributeEdit(raw: unknown): AttributeEdit | null {
  if (!isRecord(raw) || raw.kind !== "attribute") return null;
  const name = EDITABLE_ATTRIBUTES.find((candidate) => candidate === raw.name);
  return name && typeof raw.selector === "string" && typeof raw.value === "string"
    ? { kind: "attribute", selector: raw.selector, name, value: raw.value }
    : null;
}

/** A name that is the file's own stem in ASCII plus a slice of its content hash, so one picture is one file. */
export function stagedImageName(label: string, sourceHash: string, extension: string): string {
  const stem = trimTrailing(
    trimEnds(path.parse(label).name.replace(/[^A-Za-z0-9]+/g, "-"), "-").slice(0, NAME_STEM_CHARS),
    "-"
  );
  const hash = sourceHash.replace(/[^0-9a-f]/gi, "").slice(0, 8);
  return `${stem || "image"}${hash ? `-${hash}` : ""}${extension}`;
}

export interface StagedImage {
  /** The path from the page's folder the `src` takes. */
  src: string;
  /** What `writeDesignPageSibling` writes there. */
  bytes: Uint8Array;
}

/** The admitted file behind `attachmentId`, ready to be written beside the page; a refusal when it is gone or no web image. */
export async function stageImage(
  deps: Pick<IpcServerDeps, "attachments">,
  attachmentId: string
): Promise<StagedImage | DesignRefusal> {
  const summary = deps.attachments?.describe([attachmentId])[0];
  const extension = summary ? WEB_IMAGE_EXTENSIONS[summary.mediaType] : undefined;
  if (!summary || summary.kind !== "image" || !extension) return refuse("edit_image_refused");
  try {
    const bytes = await readFile(summary.originalPath);
    const name = stagedImageName(summary.label, summary.sourceHash, extension);
    return { src: `${DESIGN_IMAGE_FOLDER}/${name}`, bytes };
  } catch (error) {
    noteSuppressedError("design-image-stage.read", error, "probe");
    return refuse("edit_image_refused");
  }
}
