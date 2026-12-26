/**
 * What a saved page is called and filed as: its file type, category label,
 * title and local state key, inferred from the path, the content and what the
 * model declared.
 */

import path from "node:path";

import { trimEnds } from "../../utils/char-trim.js";

function inferArtifactType(rel: string): string {
  const ext = path.extname(rel).toLowerCase();
  if ([".html", ".htm", ".xhtml"].includes(ext)) return "html";
  if ([".ppt", ".pptx", ".key", ".odp"].includes(ext)) return "presentation";
  if ([".xlsx", ".xls", ".csv", ".ods", ".numbers"].includes(ext)) return "spreadsheet";
  if ([".doc", ".docx", ".pdf", ".rtf", ".odt"].includes(ext)) return "document";
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext)) return "image";
  if ([".json", ".jsonl", ".xml", ".yaml", ".yml"].includes(ext)) return "data";
  return ext ? ext.slice(1) : "file";
}

export function inferArtifactTypeFromContent(rel: string, content: string): string {
  const type = inferArtifactType(rel);
  if (type === "file" && /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(content)) return "html";
  return type;
}

/**
 * The category label of a page: what the model declared, else the one the page
 * already carried, else its file type. Never read from the page's words.
 */
export function resolveArtifactTemplate(
  rel: string,
  requested: unknown,
  previous?: string | null
): string {
  if (typeof requested === "string" && requested.trim()) return requested.trim().toLowerCase();
  return previous?.trim() || inferArtifactType(rel);
}

export function inferArtifactTitle(rel: string, content: string, requested: unknown): string {
  if (typeof requested === "string" && requested.trim()) return requested.trim();
  const titleMatch = content.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (titleMatch?.[1]?.trim()) return titleMatch[1].trim();
  const h1Match = content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1Match?.[1]) {
    const text = h1Match[1]
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) return text;
  }
  return path.basename(rel);
}

export function artifactStateKey(rel: string): string {
  const slug = trimEnds(
    rel
      .replace(/^artifacts\//, "")
      .replace(/\.[a-z0-9]+$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-"),
    "-"
  ).slice(0, 80);
  return `mokun:${slug || "artifact"}:state`;
}
