/**
 * Artifact kind projection — mirrors Swift `InspectorArtifactModel.swift`
 * (`Kind` extension classes + labels) and `Kind.tileTint`. Icons may differ
 * by platform glyph set; labels, grouping, tints and size formatting must not.
 */

import type { TintKey } from "../ui/theme/tokens.js";
import { uiText } from "../i18n/ui-text.js";

export type ArtifactKind =
  | "image"
  | "pdf"
  | "html"
  | "text"
  | "code"
  | "spreadsheet"
  | "presentation"
  | "document"
  | "archive"
  | "audio"
  | "video"
  | "data"
  | "folder"
  | "unknown";

const EXTENSIONS_BY_KIND: Readonly<Record<Exclude<ArtifactKind, "folder" | "unknown">, string>> = {
  image: "png|jpg|jpeg|gif|heic|heif|tiff|tif|webp|bmp|ico|avif|raw",
  pdf: "pdf",
  html: "html|htm|xhtml",
  presentation: "pptx|ppt|pptm|potx|odp|key",
  spreadsheet: "xlsx|xls|xlsm|xltx|ods|numbers|csv",
  document: "docx|doc|docm|dotx|odt|rtf|pages|epub|mobi",
  archive: "zip|tar|gz|tgz|bz2|xz|7z|rar|dmg|iso",
  audio: "mp3|wav|aac|flac|ogg|m4a|wma|opus|aiff",
  video: "mp4|mov|avi|mkv|webm|m4v|flv|wmv|ogv",
  data: "db|sqlite|sqlite3|parquet|arrow|feather|pkl|npy|npz|hdf5|h5|json|jsonl|ndjson|xml",
  text: "txt|log|md|markdown|rst|adoc|tex",
  code:
    "swift|ts|tsx|js|jsx|mjs|cjs|py|pyw|ipynb|rb|go|rs|c|h|cc|cpp|cxx|hpp|java|kt|kts|cs|vb|fs|" +
    "php|lua|r|dart|ex|exs|erl|hs|ml|clj|zig|sh|zsh|bash|fish|ps1|css|scss|sass|less|sql|" +
    "graphql|gql|proto|yaml|yml|toml|ini|cfg|env|dockerfile|tf|hcl"
};

const REGEX_BY_KIND = new Map<string, RegExp>(
  Object.entries(EXTENSIONS_BY_KIND).map(([kind, extensions]) => [
    kind,
    new RegExp(`^(${extensions})$`)
  ])
);

const LABELS: Readonly<Record<ArtifactKind, string>> = {
  image: uiText("app.domain.artifactKind.image"),
  pdf: "PDF",
  html: "HTML",
  text: uiText("app.domain.artifactKind.text"),
  code: uiText("app.domain.artifactKind.code"),
  spreadsheet: uiText("app.domain.artifactKind.spreadsheet"),
  presentation: uiText("app.domain.artifactKind.presentation"),
  document: uiText("app.domain.artifactKind.document"),
  archive: uiText("app.domain.artifactKind.archive"),
  audio: uiText("app.domain.artifactKind.audio"),
  video: uiText("app.domain.artifactKind.video"),
  data: uiText("app.domain.artifactKind.data"),
  folder: uiText("app.domain.artifactKind.folder"),
  unknown: uiText("app.domain.artifactKind.unknown")
};

/** Phosphor glyph ids — platform-equivalent artwork for Swift SF symbols. */
const ICONS: Readonly<Record<ArtifactKind, string>> = {
  image: "image",
  pdf: "file-text",
  html: "globe",
  text: "file-text",
  code: "code",
  spreadsheet: "table",
  presentation: "presentation-chart",
  document: "file-text",
  archive: "stack",
  audio: "waveform",
  video: "video",
  data: "database",
  folder: "folder",
  unknown: "file-text"
};

export function artifactKindOf(path: string): ArtifactKind {
  const tail = path.split("/").pop() ?? path;
  const lastDot = tail.lastIndexOf(".");
  if (lastDot <= 0) return "unknown";
  const ext = tail.slice(lastDot + 1).toLowerCase();
  for (const [kind, regex] of REGEX_BY_KIND) {
    if (regex.test(ext)) return kind as ArtifactKind;
  }
  return "unknown";
}

export function artifactKindLabel(kind: ArtifactKind): string {
  return LABELS[kind];
}

export function artifactKindIcon(kind: ArtifactKind): string {
  return ICONS[kind];
}

/** Swift `Kind.tileTint`: the per-family cue Finder / Drive use at a glance. */
const TINTS: Readonly<Record<ArtifactKind, TintKey>> = {
  html: "accent",
  pdf: "red",
  image: "purple",
  video: "purple",
  spreadsheet: "green",
  data: "green",
  presentation: "orange",
  document: "blue",
  text: "blue",
  code: "teal",
  audio: "pink",
  archive: "gray",
  folder: "gray",
  unknown: "gray"
};

export function artifactKindTint(kind: ArtifactKind): TintKey {
  return TINTS[kind];
}

export type FileTintRole = "accent" | "warning" | "muted";

/**
 * Swift `FileKindTint`: the chat files-changed card's glyph tint
 * (`contracts/categorical-tints.json`), coarser than the tile tint above.
 */
export function fileKindTint(path: string): FileTintRole {
  switch (path.slice(path.lastIndexOf(".") + 1).toLowerCase()) {
    case "swift":
      return "accent";
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "warning";
    default:
      return "muted";
  }
}

/**
 * Byte-count label for the detail card, mirroring Swift
 * `ByteCountFormatter.countStyle = .file` (1024-based, integer units).
 */
export function artifactSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return uiText("app.domain.artifactKind.sizeUnknown");
  if (bytes < 1024) return uiText("app.domain.artifactKind.bytes", { count: Math.round(bytes) });
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${Math.round(bytes / (1024 * 1024 * 1024))} GB`;
}
