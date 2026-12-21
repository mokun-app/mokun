import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { sharedVerb } from "./gemini-takeout.js";
import { readImport } from "./import-read.js";

const url = (id: string, prefix = "") => `https://gemini.google.com${prefix}/app/${id}`;

interface RecordSpec {
  verb: string;
  prompt: string;
  time: string;
  chat?: string[];
  answer?: string;
  files?: string[];
  image?: string;
  prefix?: string;
}

function record(spec: RecordSpec) {
  return {
    header: "Gemini Apps",
    title: `${spec.verb}${spec.prompt}`,
    time: spec.time,
    products: ["Gemini Apps"],
    ...(spec.chat
      ? { details: spec.chat.map((id) => ({ name: "From", url: url(id, spec.prefix) })) }
      : {}),
    ...(spec.answer ? { safeHtmlItem: [{ html: spec.answer }] } : {}),
    ...(spec.files ? { attachedFiles: spec.files } : {}),
    ...(spec.image ? { imageFile: spec.image } : {})
  };
}

const A = "aaaa1111bbbb2222";
const B = "cccc3333dddd4444";

/** Newest first, as Takeout writes it. */
function english(verb = "Prompted ") {
  return [
    record({
      verb: "Created Gemini Canvas titled ",
      prompt: "Trip plan",
      time: "2026-03-02T09:00:00.000Z"
    }),
    record({
      verb,
      prompt: "And the cheapest one?",
      time: "2026-03-01T10:05:00.000Z",
      chat: [A],
      answer: "<p>The <b>pear</b>.</p>"
    }),
    record({
      verb,
      prompt: "Which fruit keeps longest?",
      time: "2026-03-01T10:00:00.000Z",
      chat: [A],
      answer: "<p>Apples.</p><ul><li>Skip bananas</li><li>Cool place</li></ul>"
    }),
    record({
      verb,
      prompt: "Name a tree",
      time: "2026-02-20T08:00:00.000Z",
      chat: [B],
      answer: "<p>Oak.</p>"
    })
  ];
}

function write(name: string, value: unknown, dir = makeTempDirSync("mokun-gemini-")): string {
  const target = path.join(dir, name);
  fs.writeFileSync(target, JSON.stringify(value));
  return target;
}

function run(value: unknown) {
  return readImport({ kind: "paths", paths: [write("MyActivity.json", value)] });
}

describe("Gemini Takeout", () => {
  it("groups turns into chats by link, oldest first, and names them by the first prompt", () => {
    const bundle = run(english());
    expect(bundle.app).toBe("gemini");
    expect(bundle.conversations.map((c) => c.id).sort()).toEqual([`gemini-${A}`, `gemini-${B}`]);
    const chat = bundle.conversations.find((c) => c.id === `gemini-${A}`);
    expect(chat?.title).toBe("Which fruit keeps longest?");
    expect(chat?.messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "Which fruit keeps longest?"],
      ["assistant", expect.stringMatching(/^Apples\.\n\n[*-]\s+Skip bananas\n[*-]\s+Cool place$/)],
      ["user", "And the cheapest one?"],
      ["assistant", "The **pear**."]
    ]);
    expect(chat?.createdAt).toBe(Date.parse("2026-03-01T10:00:00.000Z"));
    expect(chat?.updatedAt).toBe(Date.parse("2026-03-01T10:05:00.000Z"));
    expect(bundle.skipped).toBe(1);
  });

  it("reads /u/1/app/ links and keeps a prompt without an answer as a lone question", () => {
    const rows = [
      record({
        verb: "Prompted ",
        prompt: "Second",
        time: "2026-03-01T10:05:00Z",
        chat: [A],
        prefix: "/u/1"
      }),
      record({
        verb: "Prompted ",
        prompt: "First",
        time: "2026-03-01T10:00:00Z",
        chat: [A],
        prefix: "/u/1",
        answer: "<p>Hi</p>"
      }),
      record({
        verb: "Prompted ",
        prompt: "Other",
        time: "2026-03-01T11:00:00Z",
        chat: [B],
        prefix: "/u/1",
        answer: "<p>Yo</p>"
      })
    ];
    const chat = run(rows).conversations.find((c) => c.id === `gemini-${A}`);
    expect(chat?.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("gives a branched record to the chat with own records nearest in time", () => {
    const rows = [
      record({
        verb: "Prompted ",
        prompt: "Branch",
        time: "2026-03-05T10:00:00Z",
        chat: [A, B],
        answer: "<p>x</p>"
      }),
      record({
        verb: "Prompted ",
        prompt: "In A",
        time: "2026-03-01T10:00:00Z",
        chat: [A],
        answer: "<p>a</p>"
      }),
      record({
        verb: "Prompted ",
        prompt: "In B",
        time: "2026-03-05T09:00:00Z",
        chat: [B],
        answer: "<p>b</p>"
      })
    ];
    const bundle = run(rows);
    const byId = Object.fromEntries(bundle.conversations.map((c) => [c.id, c.messages.length]));
    expect(byId).toEqual({ [`gemini-${A}`]: 2, [`gemini-${B}`]: 4 });
  });

  it("counts attachments as left out", () => {
    const rows = [
      record({
        verb: "Prompted ",
        prompt: "Summarize",
        time: "2026-03-01T10:00:00Z",
        chat: [A],
        answer: "<p>ok</p>",
        files: ["n.pdf", "m.pdf"],
        image: "p.jpg"
      }),
      record({
        verb: "Prompted ",
        prompt: "More",
        time: "2026-03-01T10:01:00Z",
        chat: [A],
        answer: "<p>ok</p>"
      })
    ];
    expect(run(rows).conversations[0]?.leftOut).toEqual({ images: 1, files: 2 });
  });

  it.each([
    ["English", "Prompted ", "Which fruit keeps longest?"],
    ["German-like", "Gefragt ", "Which fruit keeps longest?"],
    ["no space after the verb", "プロンプト：", "果物はどれが長持ちする？"]
  ])("strips the verb of a %s file without a word list", (_label, verb, prompt) => {
    const rows = [
      record({
        verb,
        prompt: "Zweite Frage",
        time: "2026-03-01T10:05:00Z",
        chat: [A],
        answer: "<p>b</p>"
      }),
      record({ verb, prompt, time: "2026-03-01T10:00:00Z", chat: [A], answer: "<p>a</p>" }),
      record({
        verb,
        prompt: "Zebra?",
        time: "2026-03-01T09:00:00Z",
        chat: [B],
        answer: "<p>c</p>"
      })
    ];
    const chat = run(rows).conversations.find((c) => c.id === `gemini-${A}`);
    expect(chat?.title).toBe(prompt);
    expect(chat?.messages[0]?.text).toBe(prompt);
  });

  it("keeps whole titles when no verb can be told from the prompts", () => {
    expect(sharedVerb(["Hello there"])).toBeUndefined();
    expect(sharedVerb(["Alpha one", "Beta two", "Gamma three"])).toBeUndefined();
    expect(sharedVerb(["Prompted How are you", "Prompted How is it"])).toBe("Prompted ");
    expect(sharedVerb(['"quoted one', '"quoted two'])).toBeUndefined();
  });

  it("takes a verb of several words whole when nearly every title has it", () => {
    const prompts = ["Plan a hike", "Fix my bike", "Name a cat", "Sum these", "Draw a map"];
    expect(sharedVerb(prompts.map((p) => `Sent prompt: ${p}`))).toBe("Sent prompt: ");
    const howPrompts = ["How far", "How tall", "How old", "Why now", "What else"];
    expect(sharedVerb(howPrompts.map((p) => `Prompted ${p}`))).toBe("Prompted ");
  });

  it("reads a zip with other My Activity products beside it", () => {
    const search = [
      {
        header: "Search",
        title: "Searched for pears",
        time: "2026-03-01T10:00:00Z",
        products: ["Search"],
        titleUrl: "https://www.google.com/search?q=pears"
      }
    ];
    const dir = makeTempDirSync("mokun-gemini-");
    const zip = path.join(dir, "takeout.zip");
    fs.writeFileSync(
      zip,
      zipSync({
        "Takeout/Meine Aktivitäten/Suche/MeineAktivitäten.json": strToU8(JSON.stringify(search)),
        "Takeout/Meine Aktivitäten/Gemini-Apps/MeineAktivitäten.json": strToU8(
          JSON.stringify(english("Gefragt "))
        ),
        "Takeout/Meine Aktivitäten/YouTube/MeineAktivitäten.json": strToU8("[]"),
        "Takeout/archive_browser.html": strToU8("<html></html>")
      })
    );
    const bundle = readImport({ kind: "paths", paths: [zip] });
    expect(bundle.app).toBe("gemini");
    expect(bundle.conversations).toHaveLength(2);
    expect(bundle.conversations[0]?.messages[0]?.text).not.toMatch(/^Gefragt/);
  });

  it("finds the chats when the newest records have no link", () => {
    const stubs = Array.from({ length: 5 }, (_, i) =>
      record({ verb: "Cleared ", prompt: `x${i}`, time: `2026-04-0${i + 1}T00:00:00Z` })
    );
    expect(run([...stubs, ...english()]).conversations).toHaveLength(2);
  });

  it("does not take another My Activity file or empty array for Gemini", () => {
    const search = [
      {
        header: "Search",
        title: "Searched for pears",
        time: "2026-03-01T10:00:00Z",
        titleUrl: "https://www.google.com/search?q=pears"
      }
    ];
    expect(() => run(search)).toThrow();
    expect(() => run([{ titleUrl: "https://gemini.google.com/app/ab" }])).toThrow();
  });
});
