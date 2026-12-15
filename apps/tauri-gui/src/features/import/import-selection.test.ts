import { describe, expect, it } from "vitest";
import type { ImportPreview } from "../../domain/import-preview.js";
import { buildCommit, keptMemories, keptStyle, styleChips } from "./import-selection.js";

const preview: ImportPreview = {
  previewId: "p1",
  app: "chatgpt",
  sorted: true,
  profile: { preferredName: "Ada" },
  style: { answerLength: "brief", answerTone: "warm", answerEmoji: false },
  memories: [
    { id: "m1", text: "Grows tomatoes", secret: false, past: false, defaultKeep: true },
    { id: "m2", text: "Key sk-123", secret: true, past: false, defaultKeep: false },
    { id: "m3", text: "Trip to Oslo", secret: false, past: true, defaultKeep: true }
  ],
  projects: [],
  looseConversations: { count: 0 },
  skipped: 0,
  leftOut: { images: 0, files: 0, chats: 0 }
};

describe("import selection", () => {
  it("offers one chip per stated style field and drops removed ones", () => {
    expect(styleChips(preview.style).map((chip) => chip.key)).toEqual([
      "answerLength",
      "answerTone",
      "answerEmoji"
    ]);
    expect(keptStyle(preview.style, new Set(["answerTone"]))).toEqual({
      answerLength: "brief",
      answerEmoji: false
    });
  });

  it("keeps ticked memories with edits and never a secret", () => {
    expect(
      keptMemories(preview.memories, new Set(["m1", "m2", "m3"]), {
        m1: "  Grows tomatoes and basil ",
        m3: "   "
      })
    ).toEqual([{ id: "m1", text: "Grows tomatoes and basil" }]);
  });

  it("builds the commit from exactly the choices", () => {
    const params = buildCommit(preview, {
      profile: { preferredName: " Ada ", aboutUser: "  ", responseInstructions: "" },
      removedStyle: new Set(["answerLength", "answerTone", "answerEmoji"]),
      kept: new Set(["m1"]),
      edits: {},
      projectIds: ["pr1"],
      chats: "searchable",
      rememberGeneralChats: true,
      learn: { provider: "lmstudio", model: "qwen" }
    });
    expect(params).toEqual({
      previewId: "p1",
      profile: { preferredName: "Ada" },
      memories: [{ id: "m1", text: "Grows tomatoes" }],
      projectIds: ["pr1"],
      chats: "searchable",
      rememberGeneralChats: true,
      learn: { provider: "lmstudio", model: "qwen" }
    });
  });
});
