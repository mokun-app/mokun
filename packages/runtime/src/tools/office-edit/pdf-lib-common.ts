/** Shared types and helpers of the portable PDF engine ops. */

import { readFile } from "node:fs/promises";

import { noteSuppressedError } from "../../utils/unknown-error.js";

export type Raw = Record<string, unknown>;
export type PdfLib = typeof import("@cantoo/pdf-lib");
export type PdfDoc = Awaited<ReturnType<PdfLib["PDFDocument"]["load"]>>;
export type PdfFont = Awaited<ReturnType<PdfDoc["embedFont"]>>;

/** What one op sees: the document, its raw op, and where it reports changes, outputs and failures. */
export interface PdfOpRun {
  lib: PdfLib;
  doc: PdfDoc;
  op: Raw;
  name: string;
  /** Page count before this op. */
  count: number;
  changes: string[];
  notes: string[];
  outputs: string[];
  fail: (reason: string) => void;
}

export function undrawableChars(font: PdfFont, text: string): string[] {
  const drawable = new Set(font.getCharacterSet());
  const missing = new Set<string>();
  for (const char of text) {
    if (/\s/.test(char)) continue;
    if (!drawable.has(char.codePointAt(0)!)) missing.add(char);
  }
  return [...missing];
}

export function undrawableReason(chars: readonly string[]): string {
  return `the text uses characters the built-in PDF fonts of this engine cannot draw (${chars
    .slice(0, 8)
    .join(" ")}); nothing was drawn — a stamp as an image (imagePath) works in any script`;
}

/** 1-based page list from [n] or "2-4, 7" (out-of-range pages dropped) — as PdfEdit.swift `pageNumbers`. */
export function pageNumbers(value: unknown, count: number): number[] {
  const pages: number[] = [];
  if (Array.isArray(value)) {
    for (const v of value) if (Number.isFinite(Number(v))) pages.push(Math.trunc(Number(v)));
  } else if (typeof value === "string") {
    for (const part of value.split(",")) {
      const bounds = part
        .split("-")
        .map((b) => Number.parseInt(b.trim(), 10))
        .filter(Number.isFinite);
      if (bounds.length === 2 && bounds[0]! <= bounds[1]!)
        for (let p = bounds[0]!; p <= bounds[1]!; p++) pages.push(p);
      else if (bounds.length >= 1) pages.push(bounds[0]!);
    }
  } else if (typeof value === "number") {
    pages.push(Math.trunc(value));
  }
  return pages.filter((p) => p >= 1 && p <= count);
}

export async function embedImage(doc: PdfDoc, file: string) {
  const bytes = await readFile(file).catch((error: unknown) => {
    noteSuppressedError("pdf-lib-common.embedImage", error, "probe");
    return null;
  });
  if (!bytes) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return doc.embedPng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return doc.embedJpg(bytes);
  return null;
}
