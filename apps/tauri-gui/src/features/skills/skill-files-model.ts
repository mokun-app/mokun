/**
 * Installed-skill file tree + file content wire model (`listSkillFiles` /
 * `readSkillFile`, runtime `skills/skill-files.ts`) and the pure view rules
 * of Swift `SkillDetailView` / `SkillDetailViewModel`: SKILL.md opens first,
 * Markdown gets a Preview | Source switch, source/trigger chip copy. Parsing
 * is defensive — malformed nodes are dropped, never guessed.
 */
import { isRecord } from "../../domain/is-record.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SkillFileNode {
  name: string;
  relativePath: string;
  isDirectory: boolean;
  size?: number;
  children?: SkillFileNode[];
}

export interface SkillFileContent {
  relativePath: string;
  /** Null for binary files. */
  content: string | null;
  isBinary: boolean;
  size: number;
  truncated: boolean;
}

function readNode(value: unknown): SkillFileNode | null {
  if (!isRecord(value)) return null;
  const { name, relativePath, isDirectory } = value;
  if (typeof name !== "string" || typeof relativePath !== "string") return null;
  if (typeof isDirectory !== "boolean") return null;
  const children = Array.isArray(value.children) ? readSkillFileNodes(value.children) : undefined;
  return {
    name,
    relativePath,
    isDirectory,
    ...(typeof value.size === "number" ? { size: value.size } : {}),
    ...(children ? { children } : {})
  };
}

export function readSkillFileNodes(value: unknown): SkillFileNode[] {
  if (!Array.isArray(value)) return [];
  return value.map(readNode).filter((node): node is SkillFileNode => node !== null);
}

export function readSkillFileContent(value: unknown): SkillFileContent | null {
  if (!isRecord(value) || typeof value.relativePath !== "string") return null;
  const content = typeof value.content === "string" ? value.content : null;
  return {
    relativePath: value.relativePath,
    content,
    isBinary: value.isBinary === true || content === null,
    size: typeof value.size === "number" ? value.size : 0,
    truncated: value.truncated === true
  };
}

function firstFile(nodes: readonly SkillFileNode[]): SkillFileNode | null {
  for (const node of nodes) {
    if (!node.isDirectory) return node;
    const child = firstFile(node.children ?? []);
    if (child) return child;
  }
  return null;
}

/** Swift `defaultFile(in:)`: top-level SKILL.md, else the first file depth-first. */
export function defaultSkillFile(nodes: readonly SkillFileNode[]): SkillFileNode | null {
  return (
    nodes.find((node) => !node.isDirectory && node.name.toUpperCase() === "SKILL.MD") ??
    firstFile(nodes)
  );
}

export function isMarkdownPath(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith(".md") || lower.endsWith(".markdown");
}

/** Swift `iconFor(_:)` mapped onto the bundled Phosphor ids. */
export function skillFileGlyph(path: string): string {
  const lower = path.toLowerCase();
  if (isMarkdownPath(lower)) return "article";
  if (/\.(sh|bash)$/.test(lower)) return "terminal";
  if (/\.(json|ya?ml|toml)$/.test(lower)) return "brackets-curly";
  if (/\.(png|jpe?g|gif|svg)$/.test(lower)) return "image";
  if (/\.(py|js|ts|tsx)$/.test(lower)) return "file-code";
  return "file";
}

/** Swift `sourceLabel` / `sourceIcon`. */
export function skillSourceChip(source: string | undefined): { label: string; glyph: string } {
  switch (source) {
    case "project":
      return { label: uiText("skills.source.project"), glyph: "folder" };
    case "builtin":
      return { label: uiText("skills.source.builtin"), glyph: "package" };
    case "remote":
      return { label: uiText("skills.source.remote"), glyph: "globe" };
    case "global":
      return { label: uiText("skills.source.global"), glyph: "user" };
    default:
      return { label: uiText("skills.source.personal"), glyph: "user" };
  }
}

/** Swift `triggerLabel`. */
export function skillTriggerLabel(slashCommand: string | undefined): string {
  return uiText(slashCommand ? "skills.trigger.slashAndAuto" : "skills.trigger.auto");
}

/** `/cmd` with exactly one leading slash. */
export function skillSlashLabel(slashCommand: string): string {
  return slashCommand.startsWith("/") ? slashCommand : `/${slashCommand}`;
}

/** Swift `ByteCountFormatter(.file)`-style short size. */
export function formatSkillFileSize(bytes: number): string {
  if (bytes < 1000) return uiText("skills.files.bytes", { count: bytes });
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
