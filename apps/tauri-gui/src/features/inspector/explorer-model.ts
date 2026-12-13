/**
 * Pure helpers for the inspector Explorer (Swift `InspectorFilesPanel` +
 * `WorkspaceFileTreeBuilder.fileIcon` + `GitPathStatus`).
 * No I/O here — the panel feeds listings and file reads through its ports.
 */

import type { FolderMark } from "../../domain/working-folder.js";
import { uiText } from "../../i18n/ui-text.js";

/** `WorkspaceFileTreeBuilder.fileIcon` mapped onto Phosphor ids. */
export function explorerFileGlyph(name: string): string {
  const lower = name.toLowerCase();
  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) return "package";
  if (lower === "makefile" || lower === "gnumakefile") return "wrench";
  if (lower === "package.json" || lower === "cargo.toml" || lower === "package.swift") {
    return "package";
  }
  if (lower.startsWith(".env")) return "key";
  if (lower.startsWith(".git")) return "git-branch";
  if (lower === "license" || lower.startsWith("license.")) return "seal-check";
  const dot = lower.lastIndexOf(".");
  const ext = dot > 0 ? lower.slice(dot + 1) : "";
  switch (ext) {
    case "swift":
    case "py":
    case "rb":
    case "php":
    case "java":
    case "kt":
    case "cs":
    case "c":
    case "h":
    case "cpp":
    case "hpp":
    case "m":
    case "mm":
    case "lua":
    case "go":
      return "file-code";
    case "ts":
    case "tsx":
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "brackets-curly";
    case "json":
    case "yaml":
    case "yml":
    case "toml":
    case "xml":
    case "plist":
    case "xcstrings":
    case "pbxproj":
    case "ini":
    case "cfg":
    case "md":
    case "mdx":
    case "txt":
    case "rst":
      return "file-text";
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "webp":
    case "svg":
    case "bmp":
    case "ico":
    case "heic":
    case "avif":
      return "image";
    case "html":
    case "htm":
      return "globe";
    case "css":
    case "scss":
    case "sass":
    case "less":
      return "paint-brush";
    case "rs":
      return "gear";
    case "sh":
    case "bash":
    case "zsh":
    case "fish":
    case "ps1":
      return "terminal";
    case "sql":
    case "db":
    case "sqlite":
      return "database";
    case "csv":
    case "xlsx":
      return "table";
    case "zip":
    case "gz":
    case "tgz":
    case "tar":
    case "rar":
    case "7z":
      return "archive";
    case "mp3":
    case "wav":
    case "m4a":
      return "music-notes";
    case "mp4":
    case "mov":
    case "webm":
      return "play";
    case "lock":
      return "lock";
    default:
      return "file";
  }
}

export type BadgeTone = "accent" | "success" | "warning" | "danger" | "rename" | "muted";

/** The capsule at a row's trailing edge: a git letter, or a working-folder mark. */
export interface RowBadge {
  badge: string;
  tone: BadgeTone;
  /** Hover text of the capsule. */
  title?: string;
}

/** A working-folder mark as a row badge: new → success, changed → warning (no git letters). */
export function folderMarkBadge(mark: FolderMark): RowBadge {
  return mark === "new"
    ? {
        badge: uiText("inspector.folder.markNew"),
        tone: "success",
        title: uiText("inspector.folder.createdInChat")
      }
    : {
        badge: uiText("inspector.folder.markChanged"),
        tone: "warning",
        title: uiText("inspector.folder.changedInChat")
      };
}

/** `GitPathStatus.badge` / `.color` from a porcelain XY code. */
export function gitBadge(status: string): RowBadge {
  const code = status.trim();
  if (code === "??") return { badge: "U", tone: "success" };
  if (code === "!!") return { badge: "!", tone: "muted" };
  if (code.includes("U")) return { badge: "!", tone: "danger" };
  if (code.includes("D")) return { badge: "D", tone: "danger" };
  if (code.includes("R")) return { badge: "R", tone: "rename" };
  if (code.includes("C")) return { badge: "C", tone: "success" };
  if (code.includes("A")) return { badge: "A", tone: "success" };
  if (code.includes("M")) return { badge: "M", tone: "accent" };
  return { badge: code.slice(0, 1) || "?", tone: "muted" };
}

/** Direct children of `dir` from a (possibly deeper) flat listing. */
export function directChildren<T extends { path: string }>(entries: T[], dir: string): T[] {
  const prefix = dir.length > 0 ? `${dir}/` : "";
  return entries.filter(
    (entry) => entry.path.startsWith(prefix) && !entry.path.slice(prefix.length).includes("/")
  );
}
