import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { leftOutOf } from "./import-bundle.js";
import { readImport } from "./import-read.js";

const NO_PARENT = "00000000-0000-4000-8000-000000000000";
const GARDEN = "11111111-0000-7000-8000-000000000001";

function exportFolder(files: Record<string, unknown>): string {
  const dir = makeTempDirSync("mokun-import-claude-");
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  return dir;
}

const read = (files: Record<string, unknown>) =>
  readImport({ kind: "paths", paths: [exportFolder(files)] });

const said = (
  uuid: string,
  parent: string | null,
  sender: "human" | "assistant",
  text: string,
  extra: Record<string, unknown> = {}
) => ({
  uuid,
  parent_message_uuid: parent,
  sender,
  text,
  content: text ? [{ type: "text", text }] : [],
  attachments: [],
  files: [],
  created_at: "2024-05-01T10:00:00Z",
  ...extra
});

const chat = (uuid: string, messages: unknown[]) => ({
  uuid,
  name: `Chat ${uuid}`,
  created_at: "2024-05-01T10:00:00Z",
  updated_at: "2024-05-01T11:00:00Z",
  chat_messages: messages
});

const project = (extra: Record<string, unknown> = {}) => ({
  uuid: GARDEN,
  name: "Garden plan",
  description: "",
  prompt_template: "",
  docs: [],
  ...extra
});

const textsOf = (bundle: ReturnType<typeof read>) =>
  bundle.conversations[0]?.messages.map((m) => m.text);

describe("Claude export, one file per project", () => {
  it("reads each project file and says that the chats name no project", () => {
    const bundle = read({
      "conversations.json": [chat("c1", [said("m1", NO_PARENT, "human", "Hello")])],
      // A design chat names a project of the design tool, which is none of these.
      "design_chats/d1.json": {
        uuid: "d1",
        project: { uuid: "design-1", name: "Posters" },
        messages: [{ uuid: "m1", role: "user", content: { content: "A poster" } }]
      },
      [`projects/${GARDEN}.json`]: project({
        description: "Raised beds for Mara",
        prompt_template: "Answer as a gardener.",
        docs: [{ filename: "beds.md", content: "Bed one holds beans." }]
      })
    });
    expect(bundle.projects).toEqual([
      {
        id: GARDEN,
        name: "Garden plan",
        summary: "Raised beds for Mara",
        instructions: "Answer as a gardener.",
        files: [{ name: "beds.md", text: "Bed one holds beans." }],
        conversations: []
      }
    ]);
    expect(bundle.projectChatsUnknown).toBe(true);
  });

  it("keeps a description too long for the summary as a project file", () => {
    const description = "Beans and beds. ".repeat(400).trim();
    const [imported] = read({ [`projects/${GARDEN}.json`]: project({ description }) }).projects;
    expect(imported?.summary).toBeUndefined();
    expect(imported?.files).toEqual([{ name: "description.md", text: description }]);
  });
});

describe("Claude export, memories", () => {
  const file = (filePath: string, content: string) => ({
    path: filePath,
    content,
    updated_at: "2024-06-02T08:00:00Z"
  });

  it("takes the facts of the memory files, per project, instead of the prose that retells them", () => {
    const bundle = read({
      [`projects/${GARDEN}.json`]: project(),
      "memories/account.json": {
        conversations_memory: "**Home**\n\nMara keeps a garden and likes tea.",
        project_memories: { [GARDEN]: "The garden has four beds." },
        memory_files: [
          file(
            "/topics/tea.md",
            "---\ntitle: tea\ntags: []\n---\n\n- [stated] Mara likes green tea"
          ),
          file(`/projects/${GARDEN}/overview.md`, "## Beds\n\n- [stated] The garden has four beds")
        ]
      }
    });
    expect(bundle.memories.map((m) => [m.text, m.projectId, m.date])).toEqual([
      ["Mara likes green tea", undefined, "2024-06-02"],
      ["The garden has four beds", GARDEN, "2024-06-02"]
    ]);
  });

  it("falls back to the prose without taking its bold headings for memories", () => {
    const bundle = read({
      "memories/account.json": {
        conversations_memory:
          "**Home**\n\nMara keeps a garden.\n\n*Earlier*\n\n**Tea**: Mara likes it green."
      }
    });
    expect(bundle.memories.map((m) => m.text)).toEqual([
      "Mara keeps a garden.",
      "**Tea**: Mara likes it green."
    ]);
  });
});

describe("Claude export, chats", () => {
  it("keeps only the branch the chat ended on", () => {
    const bundle = read({
      "conversations.json": [
        chat("c1", [
          said("q1", NO_PARENT, "human", "Where to eat?"),
          said("a1", "q1", "assistant", "OLD ANSWER"),
          said("a2", "q1", "assistant", "At the harbour."),
          said("q2", "a2", "human", "Thanks")
        ])
      ]
    });
    expect(textsOf(bundle)).toEqual(["Where to eat?", "At the harbour.", "Thanks"]);
  });

  it("follows the list where a message names no parent", () => {
    const bundle = read({
      "conversations.json": [
        chat("c1", [
          said("q1", NO_PARENT, "human", "Where to eat?"),
          said("a1", null, "assistant", "At the harbour.")
        ])
      ]
    });
    expect(textsOf(bundle)).toEqual(["Where to eat?", "At the harbour."]);
  });

  it("links the sources of a cited passage behind it, counting an emoji as one character", () => {
    const text = "🍵 Open daily. Closed in May.";
    const cite = (end: number, url: string) => ({
      start_index: 0,
      end_index: end,
      details: { type: "web_search_citation", url }
    });
    const bundle = read({
      "conversations.json": [
        chat("c1", [
          said("a1", NO_PARENT, "assistant", text, {
            content: [
              {
                type: "text",
                text,
                citations: [
                  cite(13, "https://www.harbour.example/menu_(new)"),
                  cite(13, "https://www.harbour.example/menu_(new)"),
                  cite(13, "https://pier.example/"),
                  cite(28, "javascript:alert(1)")
                ]
              }
            ]
          })
        ])
      ]
    });
    expect(textsOf(bundle)).toEqual([
      "🍵 Open daily. ([harbour.example](https://www.harbour.example/menu_%28new%29), [pier.example](https://pier.example/)) Closed in May."
    ]);
  });

  it("counts files once and keeps the turn of a message that was only files", () => {
    const bundle = read({
      "conversations.json": [
        chat("c1", [
          said("q1", NO_PARENT, "human", "", {
            attachments: [{ file_name: "notes.txt", extracted_content: "Beans" }],
            files: [{ file_name: "notes.txt" }, { file_name: "harbour.PNG" }]
          }),
          said("a1", "q1", "assistant", "A harbour.")
        ])
      ]
    });
    expect(textsOf(bundle)).toEqual(["[notes.txt] [harbour.PNG]", "A harbour."]);
    expect(leftOutOf(bundle)).toEqual({ images: 1, files: 1, chats: 0 });
  });

  it("brings a design chat along as a chat", () => {
    const bundle = read({
      "design_chats/d1.json": {
        uuid: "d1",
        title: "Cafe poster",
        project: { uuid: "x", name: "Posters" },
        created_at: "2024-05-01T10:00:00Z",
        messages: [
          { uuid: "m1", role: "user", content: { content: "A poster for the cafe" } },
          { uuid: "m2", role: "assistant", content: { content: "Here it is." } }
        ]
      }
    });
    expect(bundle.conversations[0]).toMatchObject({
      title: "Cafe poster",
      messages: [
        { role: "user", text: "A poster for the cafe" },
        { role: "assistant", text: "Here it is." }
      ]
    });
  });
});

describe("Claude's list of download links", () => {
  const list = {
    instructions: "Download each file.",
    data_files: [{ category: "conversations", export_url: "https://claude.ai/example/0" }]
  };

  it("is refused by name, so the client can say what to do with it", () => {
    expect(() => read({ "manifest-demo.json": list })).toThrow(
      expect.objectContaining({
        code: "download_list",
        phrase: { key: "import.error.download_list" }
      })
    );
  });

  it("is ignored beside the real export", () => {
    const bundle = read({
      "manifest-demo.json": list,
      "conversations.json": [chat("c1", [said("m1", NO_PARENT, "human", "Hello")])]
    });
    expect(bundle.conversations).toHaveLength(1);
  });
});
