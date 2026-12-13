import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { findSimilarFiles, isBinaryFile, looksBinary } from "./utils.js";

describe("findSimilarFiles", () => {
  async function fixture(): Promise<string> {
    const root = await makeTempDir("mokun-similar-");
    await mkdir(path.join(root, "events", "templates", "events", "v1"), { recursive: true });
    await mkdir(path.join(root, ".claude"), { recursive: true });
    await writeFile(path.join(root, ".DS_Store"), "");
    await writeFile(path.join(root, "events", "templates", "invoice-template.html"), "");
    await writeFile(path.join(root, "events", "templates", "invoice-templates.html"), "");
    return root;
  }

  it("offers nothing when nothing is close, dotfiles included", async () => {
    const root = await fixture();
    expect(
      await findSimilarFiles(root, path.join(root, "events/templates/events/v2/index.html"))
    ).toEqual([]);
  });

  it("ranks by similarity inside the nearest existing parent", async () => {
    const root = await fixture();
    const found = await findSimilarFiles(
      root,
      path.join(root, "events/templates/invoice-template.htm")
    );
    expect(found[0]).toBe(path.join("events", "templates", "invoice-template.html"));
    expect(found.every((entry) => !entry.includes(".DS_Store"))).toBe(true);
  });

  it("offers dot entries only for a request that starts with a dot", async () => {
    const root = await fixture();
    expect(await findSimilarFiles(root, path.join(root, ".claud"))).toEqual([".claude"]);
    expect(await findSimilarFiles(root, path.join(root, "claud"))).not.toContain(".claude");
  });
});

describe("looksBinary", () => {
  it("treats readable text, empty samples and tab/LF/CR as text", () => {
    expect(looksBinary("")).toBe(false);
    expect(looksBinary(new Uint8Array())).toBe(false);
    expect(looksBinary("Zeile eins\r\n\tZeile zwei\n")).toBe(false);
    expect(looksBinary(new TextEncoder().encode("naïve café – 日本語\n"))).toBe(false);
  });

  it("flags any NUL, in bytes and in decoded text", () => {
    expect(looksBinary(Uint8Array.from([104, 105, 0, 33]))).toBe(true);
    expect(looksBinary("abc\0def")).toBe(true);
  });

  it("flags samples whose control-character share is above one tenth", () => {
    const text = (controls: number) => `${"\u0001".repeat(controls)}${"a".repeat(100 - controls)}`;
    expect(looksBinary(text(10))).toBe(false);
    expect(looksBinary(text(11))).toBe(true);
  });
});

describe("isBinaryFile", () => {
  it("trusts a known binary extension and otherwise sniffs the sample", () => {
    const text = new TextEncoder().encode("plain text");
    expect(isBinaryFile(".zip", text)).toBe(true);
    expect(isBinaryFile(".txt", text)).toBe(false);
    expect(isBinaryFile(".txt", Uint8Array.from([1, 2, 3, 4, 65]))).toBe(true);
  });
});
