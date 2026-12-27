import { describe, expect, it, vi } from "vitest";
import { runTriggerPort } from "./run-trigger-port.js";

const messages = [
  {
    id: "u1",
    order: 1,
    role: "user",
    text: 'Sort the files.\n\n<new_files>\n["/in/a.pdf"]\n</new_files>',
    createdAt: 1,
    audience: "user"
  },
  { id: "a1", order: 2, role: "assistant", text: "Done.", createdAt: 2, audience: "user" }
];

describe("runTriggerPort", () => {
  it("stands in for the first user message of a run chat", () => {
    const onOpenAgent = vi.fn();
    const port = runTriggerPort({
      origin: { agent: "tidy", trigger: "folder" },
      messages,
      olderAvailable: false,
      agent: undefined,
      onOpenAgent
    });
    expect(port).toMatchObject({
      messageId: "u1",
      agent: "tidy",
      glyph: "folder",
      summary: "New files: a.pdf",
      detail: null
    });
    port?.onOpenAgent();
    expect(onOpenAgent).toHaveBeenCalledWith("tidy");
  });

  it("is absent for a chat the user started, an unfinished window and a run without a message", () => {
    const base = { messages, olderAvailable: false, agent: undefined, onOpenAgent: vi.fn() };
    expect(runTriggerPort({ ...base, origin: undefined })).toBeUndefined();
    expect(
      runTriggerPort({
        ...base,
        origin: { agent: "tidy", trigger: "folder" },
        olderAvailable: true
      })
    ).toBeUndefined();
    expect(
      runTriggerPort({ ...base, origin: { agent: "tidy", trigger: "folder" }, messages: [] })
    ).toBeUndefined();
  });
});
