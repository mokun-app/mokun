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

/** The words of the first `<title>` that has any; undefined when no title holds plain text. */
export function firstTitleText(content: string): string | undefined {
  return /<title[^<>]*>([^<]+)<\/title>/i.exec(content)?.[1];
}

/** The source between the first `<h1>` and the end tag after it; undefined when one is missing. */
export function firstH1Source(content: string): string | undefined {
  const open = /<h1[^<>]*>/i.exec(content);
  if (!open) return undefined;
  const from = open.index + open[0].length;
  const length = content.slice(from).search(/<\/h1>/i);
  return length === -1 ? undefined : content.slice(from, from + length);
}

export function inferArtifactTitle(rel: string, content: string, requested: unknown): string {
  if (typeof requested === "string" && requested.trim()) return requested.trim();
  const title = firstTitleText(content)?.trim();
  if (title) return title;
  const h1 = firstH1Source(content);
  if (h1) {
    const text = h1
      .replace(/<[^<>]+>/g, " ")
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
