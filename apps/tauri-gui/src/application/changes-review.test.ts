import { describe, expect, it } from "vitest";
import {
  addComment,
  chatChanges,
  codeCommentParams,
  giveBackComments,
  setCommentDraft,
  takeComments,
  type ChangeLine
} from "./changes-review.js";

const place = (line: number): ChangeLine => ({
  path: "src/a.ts",
  line,
  kind: "added",
  code: `line ${line}`
});

function comment(chat: string, line: number, text: string): void {
  setCommentDraft(chat, place(line), text);
  addComment(chat, place(line));
}

describe("changes review", () => {
  it("keeps an empty comment open and closes the field of a written one", () => {
    setCommentDraft("s1", place(1), "  ");
    addComment("s1", place(1));
    expect(chatChanges("s1").comments).toEqual([]);
    expect(chatChanges("s1").drafts.size).toBe(1);
    comment("s1", 1, " Shorter, please ");
    expect(chatChanges("s1").drafts.size).toBe(0);
    expect(codeCommentParams(chatChanges("s1").comments)).toEqual([
      { ...place(1), text: "Shorter, please" }
    ]);
  });

  it("hands a chat's comments out once, and takes them back ahead of newer ones", () => {
    comment("s2", 1, "first");
    comment("other", 1, "elsewhere");
    const taken = takeComments("s2");
    expect(taken.map(({ text }) => text)).toEqual(["first"]);
    expect(takeComments("s2")).toEqual([]);
    comment("s2", 2, "second");
    giveBackComments("s2", taken);
    expect(chatChanges("s2").comments.map(({ text }) => text)).toEqual(["first", "second"]);
    expect(chatChanges("other").comments).toHaveLength(1);
  });
});
