import { describe, expect, it } from "vitest";
import {
  buildDraftConfirm,
  draftToCreate,
  instructionExcerpt,
  prefillFromDraft
} from "./agent-draft-confirm.js";
import type { AgentDraftView } from "./agent-draft-view.js";

const draft: AgentDraftView = {
  title: "Invoice sorter",
  name: "invoice-sorter",
  description: "Files new invoices.",
  prompt: "Move every new PDF invoice into the year folder.",
  triggers: [{ kind: "folder", path: "/home/me/Inbox", pattern: "*.pdf" }],
  tools: [],
  grants: ["Read(//home/me/Inbox/**)"],
  notifyMode: "when_result",
  warnings: [{ code: "trigger_dropped", subject: "every full moon" }, { code: "from_the_future" }]
};

describe("buildDraftConfirm", () => {
  it("lines up title, handle, triggers, excerpt, grants and warnings", () => {
    const view = buildDraftConfirm(draft, {
      triggers: ["New *.pdf in Inbox"],
      grantsSummary: "Can read files in Inbox.",
      handle: "invoice-sorter"
    });
    expect(view).toMatchObject({
      title: "Invoice sorter",
      handle: "invoice-sorter",
      triggers: ["New *.pdf in Inbox"],
      excerpt: "Move every new PDF invoice into the year folder.",
      grantsSummary: "Can read files in Inbox."
    });
    expect(view.warnings).toHaveLength(2);
    expect(view.warnings[0]).toContain("every full moon");
  });

  it("cuts a long instruction to an excerpt", () => {
    const excerpt = instructionExcerpt("x".repeat(1000));
    expect(Array.from(excerpt)).toHaveLength(320);
    expect(excerpt.endsWith("…")).toBe(true);
  });
});

describe("handle and create", () => {
  it("creates a ready draft under the runtime's handle and refuses one without", () => {
    expect(draftToCreate(draft, "invoice-sorter-2")).toMatchObject({
      handle: "invoice-sorter-2",
      title: "Invoice sorter",
      grants: ["Read(//home/me/Inbox/**)"],
      notifyMode: "when_result"
    });
    // Without an answer the editor settles the handle.
    expect(draftToCreate(draft, "")).toBeNull();
    expect(draftToCreate({ ...draft, prompt: "" }, "invoice-sorter")).toBeNull();
  });

  it("pre-fills the editor with everything the model proposed", () => {
    expect(prefillFromDraft(draft, "invoice-sorter")).toMatchObject({
      title: "Invoice sorter",
      handle: "invoice-sorter",
      prompt: draft.prompt,
      triggers: draft.triggers
    });
  });
});

describe("prefillFromDraft focus", () => {
  it("lands the cursor in the part Create is missing", () => {
    expect(prefillFromDraft(draft, "").focus).toBe("handle");
    expect(prefillFromDraft({ ...draft, prompt: "" }, "a").focus).toBe("prompt");
    expect(prefillFromDraft(draft, "a").focus).toBeUndefined();
  });
});
