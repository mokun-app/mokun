/**
 * Content-first attachment classification.
 *
 * The runtime sniffs the bytes — clients never decide image-vs-document from
 * the file extension. The extension is only a hint for containers whose signature is shared
 * (ZIP-based Office files, ISO-BMFF video vs HEIC, plain text vs CSV).
 */

import { open } from "node:fs/promises";
import path from "node:path";

import { detectDocumentMediaType } from "../tools/document/source-admission.js";

export type AttachmentKind = "image" | "document";

/** What the file *is* — drives the manifest affordance, not the transport. */
export type AttachmentMediaClass =
  | "image"
  | "document"
  | "tabular"
  | "archive"
  | "audio"
  | "video"
  | "binary";

export interface AttachmentClassification {
  kind: AttachmentKind;
  mediaClass: AttachmentMediaClass;
  /** Content-derived media type (never the client's claim). */
  mediaType: string;
  /** Extension the durable copy must carry so decoders pick the right parser. */
  canonicalExtension: string;
  /** True when the declared extension disagrees with the content. */
  extensionMismatch: boolean;
}

const HEAD_BYTES = 64;

/** Raster formats the image ingestion service can deliver as pixels. */
const INGESTIBLE_IMAGE_TYPES: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/bmp": ".bmp",
  "image/tiff": ".tiff",
  "image/heic": ".heic",
  "image/avif": ".avif"
};

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);
const TABULAR_EXTENSIONS = new Set([
  ".csv",
  ".tsv",
  ".xls",
  ".xlsx",
  ".ods",
  ".jsonl",
  ".ndjson",
  ".parquet"
]);
const ZIP_DOCUMENT_EXTENSIONS = new Set([
  ".docx",
  ".pptx",
  ".xlsx",
  ".odt",
  ".odp",
  ".ods",
  ".epub"
]);
const OLE_DOCUMENT_EXTENSIONS = new Set([".doc", ".ppt", ".xls"]);
const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"]);

function isoBmffBrand(head: Buffer): string | null {
  if (head.length < 12 || head.subarray(4, 8).toString("ascii") !== "ftyp") return null;
  return head.subarray(8, 12).toString("ascii").toLowerCase();
}

/** Sniff media type, refining the shared document sniffer for image/AV containers. */
export function sniffAttachmentMediaType(head: Buffer): string {
  const brand = isoBmffBrand(head);
  if (brand) {
    if (HEIC_BRANDS.has(brand)) return "image/heic";
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (brand === "m4a " || brand === "m4b ") return "audio/mp4";
    if (brand === "qt  ") return "video/quicktime";
    return "video/mp4";
  }
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return "video/webm";
  if (head.subarray(0, 4).toString("ascii") === "fLaC") return "audio/flac";
  return detectDocumentMediaType(head);
}

export function classifyAttachmentBytes(
  head: Buffer,
  declaredName: string
): AttachmentClassification {
  const declaredExtension = path.extname(declaredName).toLowerCase();
  const mediaType = sniffAttachmentMediaType(head);

  const imageExtension = INGESTIBLE_IMAGE_TYPES[mediaType];
  if (imageExtension) {
    const declaredMatches =
      declaredExtension === imageExtension ||
      (mediaType === "image/jpeg" && declaredExtension === ".jpeg") ||
      (mediaType === "image/tiff" && declaredExtension === ".tif") ||
      (mediaType === "image/heic" && declaredExtension === ".heif");
    return {
      kind: "image",
      mediaClass: "image",
      mediaType,
      canonicalExtension: declaredMatches ? declaredExtension : imageExtension,
      extensionMismatch: !declaredMatches
    };
  }

  if (mediaType === "application/zip") {
    if (ZIP_DOCUMENT_EXTENSIONS.has(declaredExtension)) {
      return document(mediaType, declaredExtension, TABULAR_EXTENSIONS.has(declaredExtension));
    }
    return {
      kind: "document",
      mediaClass: "archive",
      mediaType,
      canonicalExtension: ".zip",
      extensionMismatch: declaredExtension !== ".zip"
    };
  }
  if (mediaType === "application/x-ole-storage") {
    // Legacy Office binaries share one OLE signature; the extension names the decoder.
    if (OLE_DOCUMENT_EXTENSIONS.has(declaredExtension)) {
      return document(mediaType, declaredExtension, declaredExtension === ".xls");
    }
    return passthrough("binary", mediaType, declaredExtension);
  }
  if (
    mediaType === "application/gzip" ||
    mediaType === "application/x-7z-compressed" ||
    mediaType === "application/vnd.rar"
  ) {
    return passthrough("archive", mediaType, declaredExtension);
  }
  if (
    mediaType.startsWith("audio/") ||
    (mediaType === "application/ogg" && AUDIO_EXTENSIONS.has(declaredExtension))
  ) {
    return passthrough("audio", mediaType, declaredExtension);
  }
  if (
    mediaType.startsWith("video/") ||
    (mediaType === "application/octet-stream" && VIDEO_EXTENSIONS.has(declaredExtension))
  ) {
    return passthrough("video", mediaType, declaredExtension);
  }
  if (mediaType === "application/vnd.apache.parquet") {
    return passthrough("tabular", mediaType, declaredExtension || ".parquet");
  }
  if (mediaType === "application/vnd.sqlite3" || mediaType === "application/octet-stream") {
    return passthrough("binary", mediaType, declaredExtension);
  }
  // PDF, RTF and text-like sources: the extension picks the decoder.
  return document(mediaType, declaredExtension, TABULAR_EXTENSIONS.has(declaredExtension));
}

function document(
  mediaType: string,
  extension: string,
  tabular: boolean
): AttachmentClassification {
  return {
    kind: "document",
    mediaClass: tabular ? "tabular" : "document",
    mediaType,
    canonicalExtension: mediaType === "application/pdf" ? ".pdf" : extension,
    extensionMismatch: mediaType === "application/pdf" && extension !== ".pdf"
  };
}

function passthrough(
  mediaClass: AttachmentMediaClass,
  mediaType: string,
  extension: string
): AttachmentClassification {
  return {
    kind: "document",
    mediaClass,
    mediaType,
    canonicalExtension: extension,
    extensionMismatch: false
  };
}

export async function classifyAttachmentFile(
  filePath: string,
  declaredName: string
): Promise<AttachmentClassification> {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return classifyAttachmentBytes(buffer.subarray(0, bytesRead), declaredName);
  } finally {
    await handle.close();
  }
}
