import path from "node:path";
import { writeFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { formatDocumentSearchSection, searchDocuments } from "./workspace-document-search.js";
import { invalidateDocumentFileListings } from "./workspace-document-listing.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("workspace_search document lane", () => {
  it("a search scoped to a plain file lists no documents and does not fail", async () => {
    const root = await makeTempDir("mokun-doc-search-file-");
    const file = path.join(root, "game.py");
    await writeFile(file, "print('battle')\n");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await searchDocuments(file, {
      query: "battle",
      maxMatches: 10,
      displayPath: (abs) => path.relative(root, abs)
    });
    expect(result).toMatchObject({ hits: [], searched: 0, skipped: 0 });
    expect(warn).not.toHaveBeenCalled();
  });

  async function mailFolder(name: string, body: string): Promise<string> {
    const root = await makeTempDir("mokun-doc-search-mail-");
    await writeFile(
      path.join(root, name),
      `From: ada@example.com\nTo: bob@example.com\nSubject: Budget\n\n${body}\n`
    );
    return root;
  }

  const search = (root: string, query: string, extra: Record<string, unknown> = {}) =>
    searchDocuments(root, {
      query,
      maxMatches: 10,
      displayPath: (abs) => path.relative(root, abs),
      ...extra
    });

  it("finds documents whose extension is upper-case", async () => {
    const root = await mailFolder("NOTE.EML", "The budget is final.");
    const result = await search(root, "budget is final");
    expect(result.searched).toBe(1);
    expect(result.hits.some((hit) => hit.startsWith("NOTE.EML#"))).toBe(true);
  });

  it("translates rg-only regex syntax instead of throwing", async () => {
    const root = await mailFolder("note.eml", "The budget is final.");
    for (const pattern of ["(?i)BUDGET is", "(?P<word>budget) is", "\\Afrom: ada"]) {
      const result = await search(root, pattern, {
        regex: true,
        caseSensitive: pattern.startsWith("\\A") ? false : undefined
      });
      expect(result.notice, pattern).toBeUndefined();
      expect(result.hits.length, pattern).toBeGreaterThan(0);
    }
  });

  it("reports a pattern JS cannot compile and keeps the lane from throwing", async () => {
    const root = await mailFolder("note.eml", "The budget is final.");
    const result = await search(root, "(?<=budget", { regex: true });
    expect(result.hits).toEqual([]);
    expect(result.notice).toMatch(/document content not searched/);
    expect(formatDocumentSearchSection(result)).toMatch(/^\[document content not searched/);
  });

  it("cuts a catastrophically backtracking regex instead of freezing", async () => {
    const root = await mailFolder("note.eml", `${"a".repeat(60)}b`);
    const started = Date.now();
    const result = await search(root, "^(a+)+$", { regex: true });
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(result.notice).toMatch(/document search stopped/);
  }, 20_000);

  it("reuses the file listing briefly and sees new documents once it is invalidated", async () => {
    const root = await mailFolder("first.eml", "The budget is final.");
    const run = () =>
      searchDocuments(root, {
        query: "budget is final",
        maxMatches: 10,
        displayPath: (abs) => path.relative(root, abs)
      });
    expect((await run()).searched).toBe(1);

    await writeFile(
      path.join(root, "second.eml"),
      "From: ada@example.com\nTo: bob@example.com\nSubject: Budget\n\nThe budget is final.\n"
    );
    expect((await run()).searched).toBe(1);

    invalidateDocumentFileListings();
    expect((await run()).searched).toBe(2);
  });

  it("says which documents a capped or unreadable search never looked into", async () => {
    const root = await makeTempDir("mokun-doc-search-cap-");
    for (let i = 0; i < 402; i++) {
      await writeFile(
        path.join(root, `notiz-${String(i).padStart(3, "0")}.eml`),
        `Subject: Notiz ${i}\nFrom: a@example.com\n\nTermin steht.\n`
      );
    }
    await writeFile(path.join(root, "kaputt.docx"), "not a zip archive");
    const result = await searchDocuments(root, {
      query: "Zinnober",
      maxMatches: 5,
      displayPath: (abs) => path.relative(root, abs)
    });
    expect(result.notice).toContain("only the first 400 of 403 documents");
    expect(result.notice).toContain("could not be read: kaputt.docx");
    expect(formatDocumentSearchSection(result)).toContain("403 documents");
  });
});
