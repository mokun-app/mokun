import { copyFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { generateCoworkCorpus, type CoworkCorpus } from "../document/fixtures/cowork-corpus.js";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";
import { nearestText, type TextPart } from "./nearest-text.js";

let dir: string;
let corpus: CoworkCorpus;
beforeAll(async () => {
  dir = await makeTempDir("mokun-nearest-text-");
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-nearest-corpus-"));
}, 60_000);

async function run(file: string, ops: unknown): Promise<EditDocumentOutcome> {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  return result;
}

async function fixtureDocx(): Promise<string> {
  const { Document, Packer, Paragraph, TextRun } = await import("docx");
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ children: [new TextRun("Harbour Lights Annual Report")] }),
          new Paragraph({
            children: [new TextRun("The “north pier” reopens on 5 May.")]
          }),
          new Paragraph({ children: [new TextRun("Visitors may book a boat tour.")] }),
          new Paragraph({ children: [new TextRun("Tickets are sold at the kiosk.")] })
        ]
      }
    ]
  });
  const file = path.join(dir, `report-${Date.now()}-${Math.random().toString(36).slice(2)}.docx`);
  await writeFile(file, await Packer.toBuffer(doc));
  return file;
}

async function missReason(file: string, op: Record<string, unknown>): Promise<string> {
  const result = await run(file, [op]);
  expect(result.failed).toHaveLength(1);
  return result.failed[0]!.reason;
}

describe("edit_document misses name the closest text", () => {
  it("quotes the document's own curly quotes when the find used straight ones", async () => {
    const file = await fixtureDocx();
    const reason = await missReason(file, {
      op: "replace_text",
      find: 'The "north pier" reopens',
      replace: "x"
    });
    expect(reason).toContain('closest text: "The “north pier” reopens" (paragraph 2)');
  });

  it("quotes the non-breaking space and the case of the document", async () => {
    const file = await fixtureDocx();
    const reason = await missReason(file, {
      op: "replace_text",
      find: "reopens on 5 may",
      replace: "x"
    });
    expect(reason).toContain('closest text: "reopens on 5 May" (paragraph 2)');
  });

  it("finds a near spelling that differs by a letter", async () => {
    const file = await fixtureDocx();
    const reason = await missReason(file, {
      op: "replace_text",
      find: "Tickets are sold at the kiosque.",
      replace: "x"
    });
    expect(reason).toContain('closest text: "Tickets are sold at the kiosk." (paragraph 4)');
  });

  it("tells a find across a paragraph break to send one op per paragraph", async () => {
    const file = await fixtureDocx();
    const reason = await missReason(file, {
      op: "replace_text",
      find: "may book a boat tour.\nTickets are sold",
      replace: "x"
    });
    expect(reason).toContain("from paragraph 3 to paragraph 4");
    expect(reason).toContain("one op per paragraph");
  });

  it("adds no closest text for an unrelated find", async () => {
    const file = await fixtureDocx();
    const reason = await missReason(file, {
      op: "replace_text",
      find: "quarterly revenue forecast",
      replace: "x"
    });
    expect(reason).toBe('"quarterly revenue forecast" not found');
  });

  it("hints for the paragraph-anchored ops too", async () => {
    const file = await fixtureDocx();
    const reason = await missReason(file, {
      op: "add_comment",
      on: "harbour lights  annual report!",
      text: "check"
    });
    expect(reason).toContain('no paragraph contains "harbour lights  annual report!"');
    expect(reason).toContain('closest text: "Harbour Lights Annual Report" (paragraph 1)');
  });

  it("lists the text of a named pptx slide when nothing is close", async () => {
    const file = path.join(dir, "deck.pptx");
    await copyFile(corpus.files.pptx, file);
    const reason = await missReason(file, {
      op: "replace_text",
      find: "zzz qqq xxx unmatched phrase",
      replace: "x",
      slide: 1
    });
    expect(reason).toContain("not found on slide 1");
    expect(reason).toContain("the slide's text: ");
  });

  it("quotes the closest pptx text with its slide", async () => {
    const file = path.join(dir, "deck-near.pptx");
    await copyFile(corpus.files.pptx, file);
    const text = (await extractDocumentArtifact(file)).text;
    expect(text).toContain("Budgetplanung");
    const reason = await missReason(file, {
      op: "replace_text",
      find: "BUDGETPLANUNG",
      replace: "x"
    });
    expect(reason).toMatch(/closest text: ".*" \(slide \d+\)/);
  });

  it("numbers ops from 1 in reasons while failed[].index counts from 0", async () => {
    const file = await fixtureDocx();
    const result = await run(file, [
      { op: "replace_text", find: "Harbour", replace: "Port" },
      "nope"
    ]);
    expect(result.failed.map((f) => f.index)).toEqual([1]);
    expect(result.failed[0]!.reason).toContain("op 2 is not an op object");
  });
});

describe("nearestText", () => {
  const parts: TextPart[] = [
    { label: "paragraph 1", group: "a", text: "Alpha beta gamma" },
    { label: "paragraph 2", group: "a", text: "" },
    { label: "paragraph 3", group: "a", text: "delta epsilon" },
    { label: "paragraph 1", group: "b", text: "zeta eta" }
  ];

  it("does not join text across groups", () => {
    expect(nearestText(parts, "epsilon zeta")?.kind).not.toBe("spans");
  });

  it("joins neighbours of one group over an empty paragraph", () => {
    expect(nearestText(parts, "gamma delta")).toEqual({
      kind: "spans",
      from: "paragraph 1",
      to: "paragraph 3"
    });
  });

  it("returns null when the needle already matches byte for byte", () => {
    expect(nearestText(parts, "Alpha beta")).toBeNull();
  });
});
