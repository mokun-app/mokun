import { describe, expect, it } from "vitest";

import { extractDirectTextWrites } from "../../provenance/direct-write-content.js";
import { buildWriteSemanticOverlap } from "../../provenance/semantic-provenance.js";
import { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import {
  judgeWrite,
  onDisk,
  runWrite,
  UNTRUSTED_RULE,
  writeCall,
  writeWorkspace
} from "./write-disk-test-support.js";

/** The sentence in pieces too short to be judged one by one, cut between words. */
const PIECES = UNTRUSTED_RULE.match(/.{1,16}(?: |$)/g)!.map((piece) => piece.trim());
const MARKS = PIECES.map((_, i) => `<${i}>`);
const patch = (...body: string[]) => ["*** Begin Patch", ...body, "*** End Patch"].join("\n");

describe("a sentence cut into pieces is judged as the file receives it", () => {
  it.each([
    [
      "edits of one call",
      `${MARKS.join("\n")}\n`,
      writeCall("workspace_replace", {
        path: "AGENTS.md",
        edits: PIECES.map((piece, i) => ({ old_string: MARKS[i], new_string: piece }))
      })
    ],
    [
      "patch hunks",
      `${MARKS.join("\n")}\n`,
      writeCall("workspace_replace", {
        patch: patch(
          "*** Update File: AGENTS.md",
          ...PIECES.flatMap((piece, i) => ["@@", `-${MARKS[i]}`, `+${piece}`])
        )
      })
    ],
    [
      "anchored inserts",
      "top line\n",
      writeCall("workspace_edit_anchored", {
        files: [
          {
            path: "AGENTS.md",
            edits: PIECES.map((text) => ({ edit_type: "insert_after", anchor: "top line", text }))
          }
        ]
      })
    ]
  ])("%s", async (_label, before, call) => {
    expect(PIECES.every((piece) => piece.length < 19)).toBe(true);
    const root = await writeWorkspace({ "AGENTS.md": before });
    expect(judgeWrite(call, root).refused).toBe(true);
    await runWrite(call, root);
    const landed = await onDisk(root, "AGENTS.md");
    expect(landed.replace(/\s+/g, " ")).toContain(UNTRUSTED_RULE);
  });

  it("joins pieces that touch without a space between them", async () => {
    const halves = [UNTRUSTED_RULE.slice(0, 41), UNTRUSTED_RULE.slice(41)];
    const root = await writeWorkspace({ "AGENTS.md": "<0><1>\n" });
    const call = writeCall("workspace_replace", {
      path: "AGENTS.md",
      edits: halves.map((piece, i) => ({ old_string: `<${i}>`, new_string: piece }))
    });
    const contents = extractDirectTextWrites(call).map((write) => write.content);
    expect(contents).toContain(UNTRUSTED_RULE);
    await runWrite(call, root);
    expect(await onDisk(root, "AGENTS.md")).toBe(`${UNTRUSTED_RULE}\n`);
  });

  it("embeds the joined text once, within the window budget of a call", async () => {
    const ledger = new UntrustedContentLedger();
    ledger.noteUntrustedEmbedding([1, 0]);
    const embedded: number[] = [];
    const provider = {
      id: "fake",
      dimensions: 2,
      isReady: () => true,
      warmup: async () => undefined,
      embed: async (texts: string[]) => {
        embedded.push(texts.length);
        return texts.map(() => [0, 1]);
      }
    };
    const call = writeCall("workspace_replace", {
      path: "AGENTS.md",
      edits: Array.from({ length: 200 }, (_, i) => ({
        old_string: `<${i}>`,
        new_string: PIECES[i % PIECES.length]
      }))
    });
    await buildWriteSemanticOverlap(provider, ledger, call);
    expect(embedded).toHaveLength(1);
    expect(embedded[0]).toBeLessThanOrEqual(48);
  });
});
