/** Magic bytes of a document source: the expected container per extension and the detected media type. */

import { looksBinary } from "../workspace-read/utils.js";

export const ZIP_CONTAINER_EXTENSIONS = new Set([
  ".docx",
  ".pptx",
  ".xlsx",
  ".odt",
  ".odp",
  ".ods",
  ".epub"
]);
const OLE_CONTAINER_EXTENSIONS = new Set([".doc", ".ppt", ".xls"]);

export function startsWith(bytes: Buffer, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function hasZipSignature(bytes: Buffer): boolean {
  return (
    startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWith(bytes, [0x50, 0x4b, 0x07, 0x08])
  );
}

export function hasExpectedSignature(ext: string, bytes: Buffer): boolean {
  if (ZIP_CONTAINER_EXTENSIONS.has(ext)) return hasZipSignature(bytes);
  if (OLE_CONTAINER_EXTENSIONS.has(ext)) {
    return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  }
  if (ext === ".pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (ext === ".rtf") return bytes.subarray(0, 5).toString("ascii") === "{\\rtf";
  if (ext === ".png") return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]);
  if (ext === ".jpg" || ext === ".jpeg") return startsWith(bytes, [0xff, 0xd8, 0xff]);
  if (ext === ".gif") return bytes.subarray(0, 4).toString("ascii") === "GIF8";
  if (ext === ".bmp") return bytes.subarray(0, 2).toString("ascii") === "BM";
  if (ext === ".tif" || ext === ".tiff") {
    return (
      startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])
    );
  }
  if (ext === ".webp") {
    return (
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (ext === ".heic" || ext === ".heif") {
    return bytes.subarray(4, 8).toString("ascii") === "ftyp";
  }
  return true;
}

export function detectDocumentMediaType(bytes: Buffer): string {
  if (
    startsWith(bytes, [0xef, 0xbb, 0xbf]) ||
    startsWith(bytes, [0xff, 0xfe]) ||
    startsWith(bytes, [0xfe, 0xff])
  )
    return "text/plain";
  if (hasZipSignature(bytes)) return "application/zip";
  if (startsWith(bytes, [0x1f, 0x8b])) return "application/gzip";
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "application/x-7z-compressed";
  if (bytes.subarray(0, 7).toString("ascii") === "Rar!\x1a\x07") return "application/vnd.rar";
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  if (bytes.subarray(0, 2).toString("ascii") === "BM") return "image/bmp";
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a]))
    return "image/tiff";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WAVE"
  )
    return "audio/wav";
  if (bytes.subarray(0, 4).toString("ascii") === "OggS") return "application/ogg";
  if (bytes.subarray(0, 3).toString("ascii") === "ID3" || startsWith(bytes, [0xff, 0xfb]))
    return "audio/mpeg";
  if (bytes.subarray(0, 16).toString("ascii") === "SQLite format 3\0")
    return "application/vnd.sqlite3";
  if (bytes.subarray(0, 4).toString("ascii") === "PAR1") return "application/vnd.apache.parquet";
  if (bytes.subarray(4, 8).toString("ascii") === "ftyp") return "video/mp4";
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
    return "application/x-ole-storage";
  return looksBinary(bytes) ? "application/octet-stream" : "text/plain";
}
