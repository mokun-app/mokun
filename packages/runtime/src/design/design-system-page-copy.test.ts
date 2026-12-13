import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { writeDesignSystem } from "./design-system-import.js";

const SESSION = "35d76c35-ca04-4e06-b60e-e89c676d9476";
const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe("a changed design system reaches the pages that link it", () => {
  it("copies the new files next to linked pages and leaves other pages alone", () => {
    const root = makeTempDirSync("design-system-refresh-");
    const system = (accent: string) => ({
      markdown: "# Quartz",
      files: new Map([["tokens.css", enc(`:root{--accent:${accent}}`)]])
    });
    writeDesignSystem(system("#111111"), root);

    const artifacts = path.join(root, "chats", SESSION, "artifacts");
    const linked = path.join(artifacts, "home", "home.html");
    const plain = path.join(artifacts, "notes", "notes.html");
    write(linked, '<head><link rel="stylesheet" href="design-system/tokens.css"></head>');
    write(plain, "<head></head>");
    // The page's copy is as old as the system it was made from.
    const copy = path.join(artifacts, "home", "design-system", "tokens.css");
    write(copy, ":root{--accent:#111111}");
    const past = new Date(Date.now() - 60_000);
    utimesSync(copy, past, past);

    writeDesignSystem(system("#222222"), root);

    expect(readFileSync(copy, "utf8")).toBe(":root{--design-system:;--accent:#222222}");
    expect(() =>
      readFileSync(path.join(artifacts, "notes", "design-system", "tokens.css"))
    ).toThrow();
  });
});
