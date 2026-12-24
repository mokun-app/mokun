import { describe, expect, it } from "vitest";

import { RunNoteLatches } from "../loop-turn/loop-turn-notes.js";
import { recoverUnreadAttachments } from "./finalize-turn.js";

describe("recoverUnreadAttachments honours a question as a yield", () => {
  const loopCtx = { notes: new RunNoteLatches(), attachmentEvidencePaths: ["uploads/a.pdf"] };
  const tctx = { loopCtx } as never;
  const answer = { text: "Welche Seiten soll ich auswerten?", reasoningContent: undefined };
  // No `history`: reaching the unread-target lookup throws, so a null result
  // proves the question stopped the recovery before it looked.
  const host = { responseMode: "chat" } as never;

  it("does not nudge when the answer ends asking", async () => {
    await expect(recoverUnreadAttachments(host, tctx, answer, true)).resolves.toBeNull();
    expect(loopCtx.notes.has("attachment_evidence")).toBe(false);
  });
});
