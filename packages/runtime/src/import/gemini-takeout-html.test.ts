import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { resolveStampTimes } from "./gemini-activity-time.js";
import { readImport } from "./import-read.js";

const A = "aaaa1111bbbb2222";
const B = "cccc3333dddd4444";
const link = (id: string) =>
  `<a href="https://gemini.google.com/app/${id}">https://gemini.google.com/app/${id}</a>`;

interface CellSpec {
  verb?: string;
  prompt: string;
  notes?: string[];
  stamp: string;
  answer?: string;
  chat: string;
  image?: boolean;
}

function cell(spec: CellSpec): string {
  const notes = (spec.notes ?? []).map((n) => `${n}<br>`).join("");
  return (
    `<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid">` +
    `<div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">Gemini-Apps<br></p></div>` +
    `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${spec.verb ?? "Sent prompt: "}${spec.prompt}<br>${notes}${spec.stamp}<br>${spec.answer ?? ""}</div>` +
    `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right">${spec.image ? '<img src="x.png" class="image-preview">' : ""}</div>` +
    `<div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption"><b>Details:</b><br>${link(spec.chat)}</div>` +
    `</div></div>`
  );
}

const page = (cells: string[]) =>
  `<html><head><meta charset="utf-8"><title>My Activity</title></head><body><div class="mdl-grid">${cells.join("\n")}</div></body></html>`;

function run(html: string, name = "MyActivity.html") {
  const file = path.join(makeTempDirSync("mokun-gemini-html-"), name);
  fs.writeFileSync(file, html);
  return readImport({ kind: "paths", paths: [file] });
}

/** Enough answered cells in a side chat for a two-word verb to be told from the prompts. */
function filler(): string[] {
  return ["Wer", "Wie", "Was", "Wo", "Wann"].map((word, i) =>
    cell({
      prompt: `${word} ${i}?`,
      stamp: `0${i + 1}.11.2026, 07:00:00 CET`,
      chat: "eeee5555ffff6666",
      answer: "<p>ok</p>"
    })
  );
}

/** Newest first. */
function german(): string {
  return page([
    cell({
      prompt: "Und die billigste?",
      stamp: "21.12.2026, 08:20:00 CET",
      chat: A,
      answer: "<p>Die <strong>Birne</strong>.</p>"
    }),
    cell({
      prompt: "Welche Frucht h&auml;lt am l&auml;ngsten?\nBitte kurz &amp; knapp.",
      notes: ["2&nbsp;files attached.", "-&nbsp; plan.png", "-&nbsp; data.csv"],
      stamp: "21.12.2026,&nbsp;08:15:32 CET",
      chat: A,
      answer:
        "<div><h2>Antwort</h2><p>&Auml;pfel.<br>Dann Birnen.</p><pre><code>x = 1</code></pre>" +
        "<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table></div><p></p>"
    }),
    cell({
      prompt: "Nenne einen Baum",
      stamp: "13.12.2026, 07:00:00 CET",
      chat: B,
      answer: "<p>Eiche.</p>"
    }),
    cell({ prompt: "Ohne Antwort", stamp: "12.12.2026, 06:00:00 CET", chat: B, answer: "<p></p>" }),
    ...filler()
  ]);
}

describe("Gemini Takeout HTML", () => {
  it("groups cells into chats, strips the verb and reads text, notes and answer", () => {
    const bundle = run(german());
    expect(bundle.app).toBe("gemini");
    expect(bundle.conversations.map((c) => c.id).sort()).toEqual([
      `gemini-${A}`,
      `gemini-${B}`,
      "gemini-eeee5555ffff6666"
    ]);
    const chat = bundle.conversations.find((c) => c.id === `gemini-${A}`);
    expect(chat?.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(chat?.messages[0]?.text).toBe("Welche Frucht hält am längsten?\nBitte kurz & knapp.");
    expect(chat?.messages[1]?.text).toMatch(/Antwort[\s\S]*Äpfel\.[\s\S]*x = 1[\s\S]*\|/);
    expect(chat?.messages[2]?.text).toBe("Und die billigste?");
    expect(chat?.leftOut).toEqual({ images: 0, files: 2 });
  });

  it("reads dd.mm.yyyy as day first when a day exceeds 12, as local time", () => {
    const chat = run(german()).conversations.find((c) => c.id === `gemini-${A}`);
    expect(chat?.createdAt).toBe(new Date(2026, 11, 21, 8, 15, 32).getTime());
    expect(chat?.updatedAt).toBe(new Date(2026, 11, 21, 8, 20, 0).getTime());
  });

  it("uses month first when a second group exceeds 12", () => {
    const [a, b] = resolveStampTimes(["12/21/2026, 08:00:00", "03/04/2026, 09:30:00"]);
    expect(a).toBe(new Date(2026, 11, 21, 8, 0, 0).getTime());
    expect(b).toBe(new Date(2026, 2, 4, 9, 30, 0).getTime());
  });

  it("reads year-first stamps and English month names", () => {
    const [iso, english] = resolveStampTimes([
      "2026-12-21 08:15:32",
      "Mar 27, 2026, 12:09:53 PM EDT"
    ]);
    expect(iso).toBe(new Date(2026, 11, 21, 8, 15, 32).getTime());
    expect(english).toBe(Date.parse("2026-03-27T16:09:53Z"));
  });

  it("keeps document order for a stamp that cannot be read", () => {
    const [newest, unknown, oldest] = resolveStampTimes([
      "21.12.2026, 10:00:00",
      "21. Dez. 2026, 09:00:00",
      "21.12.2026, 08:00:00"
    ]);
    expect(oldest).toBe(new Date(2026, 11, 21, 8).getTime());
    expect(unknown).toBe((oldest as number) + 1);
    expect(newest).toBeGreaterThan(unknown as number);
  });

  it("orders turns of a chat by time and counts image previews as left out", () => {
    const html = page([
      cell({ prompt: "Zweite", stamp: "02.01.2026, 10:00:00", chat: A, answer: "<p>b</p>" }),
      cell({
        prompt: "Erste",
        notes: ["1&nbsp;file attached."],
        stamp: "01.01.2026, 10:00:00",
        chat: A,
        image: true,
        answer: "<p>a</p>"
      }),
      ...filler()
    ]);
    const chat = run(html).conversations.find((c) => c.id === `gemini-${A}`);
    expect(chat?.messages.map((m) => m.text)).toEqual(["Erste", "a", "Zweite", "b"]);
    expect(chat?.leftOut).toEqual({ images: 1, files: 1 });
  });

  it("reads a zip with umlaut folders and ignores other Takeout html", () => {
    const other = page([
      `<div class="outer-cell"><div class="mdl-grid"><div class="content-cell mdl-typography--body-1">` +
        `Searched for <a href="https://www.google.com/search?q=pears">pears</a><br>01.01.2026, 10:00:00</div></div></div>`
    ]);
    const dir = makeTempDirSync("mokun-gemini-html-");
    const zip = path.join(dir, "takeout.zip");
    fs.writeFileSync(
      zip,
      zipSync({
        "Takeout/Meine Aktivitäten/Gemini-Apps/MeineAktivitäten.html": strToU8(german()),
        "Takeout/Meine Aktivitäten/Suche/MeineAktivitäten.html": strToU8(other),
        "Takeout/archive_browser.html": strToU8("<html><body>index</body></html>")
      })
    );
    const bundle = readImport({ kind: "paths", paths: [zip] });
    expect(bundle.app).toBe("gemini");
    expect(bundle.conversations).toHaveLength(3);
  });

  it("does not take another product's activity page for Gemini", () => {
    const html = page([
      `<div class="outer-cell"><div class="content-cell mdl-typography--body-1">` +
        `Visited <a href="https://example.com/app/abcdef12">x</a><br>01.01.2026, 10:00:00</div></div>`
    ]);
    expect(() => run(html)).toThrow();
  });
});
