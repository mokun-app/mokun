import { describe, expect, it } from "vitest";
import {
  buildDraftConfirm,
  draftHandle,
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
    const view = buildDraftConfirm(draft, [], {
      triggers: ["New *.pdf in Inbox"],
      grantsSummary: "Can read files in Inbox."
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
  it("makes the model's handle unique, else takes the runtime's suggestion for the title", () => {
    expect(draftHandle(draft, ["Invoice-Sorter"])).toBe("invoice-sorter-2");
    expect(draftHandle({ ...draft, name: "" }, [], "invoice-sorter-3")).toBe("invoice-sorter-3");
    // Without a suggestion (the route cannot answer) the editor settles the handle.
    expect(draftHandle({ ...draft, name: "" }, [])).toBe("");
  });

  it("creates a ready draft and refuses one the editor must settle first", () => {
    const ready = draftToCreate(draft, []);
    expect(ready).toMatchObject({
      handle: "invoice-sorter",
      title: "Invoice sorter",
      grants: ["Read(//home/me/Inbox/**)"],
      notifyMode: "when_result"
    });
    expect(draftToCreate({ ...draft, name: "", title: "日本語" }, [], "agent")).toMatchObject({
      handle: "agent"
    });
    expect(draftToCreate({ ...draft, name: "" }, [])).toBeNull();
    expect(draftToCreate({ ...draft, name: "", title: "" }, [])).toBeNull();
    expect(draftToCreate({ ...draft, prompt: "" }, [])).toBeNull();
  });

  it("pre-fills the editor with everything the model proposed", () => {
    expect(prefillFromDraft(draft, [])).toMatchObject({
      title: "Invoice sorter",
      handle: "invoice-sorter",
      prompt: draft.prompt,
      triggers: draft.triggers
    });
  });
});

describe("prefillFromDraft focus", () => {
  it("lands the cursor in the part Create is missing", () => {
    expect(prefillFromDraft({ ...draft, name: "", title: "" }, []).focus).toBe("handle");
    expect(prefillFromDraft({ ...draft, prompt: "" }, []).focus).toBe("prompt");
    expect(prefillFromDraft(draft, []).focus).toBeUndefined();
  });
});
