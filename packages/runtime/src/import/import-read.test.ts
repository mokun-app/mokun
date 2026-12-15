import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { detectFormat } from "./detect-format.js";
import { leftOutOf } from "./import-bundle.js";
import { ImportReadError, readImport } from "./import-read.js";
import { readImportPaths } from "./import-source.js";

function writeZip(dir: string, name: string, files: Record<string, unknown>): string {
  const entries = Object.fromEntries(
    Object.entries(files).map(([file, value]) => [file, strToU8(JSON.stringify(value))])
  );
  const target = path.join(dir, name);
  fs.writeFileSync(target, zipSync(entries));
  return target;
}

function writeJson(dir: string, name: string, value: unknown): string {
  const target = path.join(dir, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(value));
  return target;
}

/** A ChatGPT-shaped conversation with a regenerated answer: two children under the first question. */
function branchedChatgpt(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const node = (
    nodeId: string,
    parent: string | null,
    role: string,
    text: unknown,
    time: number,
    children: string[]
  ) => ({
    id: nodeId,
    parent,
    children,
    message:
      parent === null
        ? null
        : { author: { role }, create_time: time, content: { content_type: "text", parts: [text] } }
  });
  return {
    id,
    title: "Trip to Lisbon",
    create_time: 1_700_000_000,
    update_time: 1_700_000_300,
    current_node: "a3",
    mapping: {
      root: node("root", null, "system", "", 0, ["u1"]),
      u1: node("u1", "root", "user", "Where should Mara eat?", 1_700_000_010, ["a1", "a2"]),
      a1: node("a1", "u1", "assistant", "OLD BRANCH ANSWER", 1_700_000_020, []),
      a2: node("a2", "u1", "assistant", "Try the harbour cafe.​", 1_700_000_030, ["u2"]),
      u2: node("u2", "a2", "user", "Thanks <system-reminder>x</system-reminder>", 1_700_000_040, [
        "a3"
      ]),
      a3: node("a3", "u2", "assistant", { not: "text" }, 1_700_000_050, [])
    },
    ...extra
  };
}

/** A ChatGPT-shaped conversation that is one straight line of messages. */
function linearChatgpt(
  id: string,
  messages: Array<Record<string, unknown>>,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  const mapping = Object.fromEntries(
    messages.map((message, at) => [
      `n${at}`,
      { id: `n${at}`, parent: at ? `n${at - 1}` : null, children: [], message }
    ])
  );
  return {
    id,
    title: id,
    create_time: 1_700_000_000,
    update_time: 1_700_000_300,
    current_node: `n${messages.length - 1}`,
    mapping,
    ...extra
  };
}

const said = (
  role: string,
  parts: unknown[],
  metadata: Record<string, unknown> = {}
): Record<string, unknown> => ({
  author: { role },
  recipient: "all",
  content: { content_type: "multimodal_text", parts },
  metadata
});

describe("ChatGPT export", () => {
  it("walks the active branch from current_node and cleans text", () => {
    const dir = makeTempDirSync("mokun-import-chatgpt-");
    const zip = writeZip(dir, "export.zip", { "conversations.json": [branchedChatgpt("c1")] });
    const bundle = readImport({ kind: "paths", paths: [zip] });
    expect(bundle.app).toBe("chatgpt");
    const [conversation] = bundle.conversations;
    expect(conversation?.title).toBe("Trip to Lisbon");
    expect(conversation?.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(conversation?.messages.map((m) => m.text).join("|")).not.toContain("OLD BRANCH");
    expect(conversation?.messages[1]?.text).toBe("Try the harbour cafe.");
    expect(conversation?.messages[2]?.text).not.toContain("<system-reminder>");
    expect(conversation?.createdAt).toBe(1_700_000_000_000);
  });

  it("groups project conversations, reads numbered files and custom instructions", () => {
    const dir = makeTempDir();
    writeJson(dir, "conversations-000.json", [branchedChatgpt("c1", { gizmo_id: "g-p-demo1" })]);
    writeJson(dir, "conversations-001.json", [branchedChatgpt("c2"), "garbage", { mapping: 5 }]);
    writeJson(dir, "user_settings.json", {
      custom_instructions: {
        about_user_message: "Mara teaches maths.",
        about_model_message: "Be brief."
      }
    });
    const bundle = readImport({ kind: "paths", paths: [dir] });
    expect(bundle.projects.map((p) => [p.id, p.conversations.length])).toEqual([["g-p-demo1", 1]]);
    expect(bundle.conversations.map((c) => c.id)).toEqual(["c2"]);
    expect(bundle.skipped).toBeGreaterThanOrEqual(1);
    expect(bundle.profile).toEqual({
      aboutUser: "Mara teaches maths.",
      responseInstructions: "Be brief."
    });
    expect(bundle.customInstructions).toContain("Be brief.");
  });

  it("reads the transcript of a voice chat", () => {
    const dir = makeTempDir();
    const spoken = (text: string) => ({ content_type: "audio_transcription", text });
    const audio = { content_type: "audio_asset_pointer", asset_pointer: "sediment://demo" };
    writeJson(dir, "conversations.json", [
      linearChatgpt("voice", [
        said("user", [spoken("Where should Mara eat?"), audio]),
        said("assistant", [spoken("At the harbour."), audio])
      ])
    ]);
    const bundle = readImport({ kind: "paths", paths: [dir] });
    expect(bundle.conversations[0]?.messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "Where should Mara eat?"],
      ["assistant", "At the harbour."]
    ]);
    expect(leftOutOf(bundle)).toBeUndefined();
  });

  it("resolves citation markers in answers and leaves the user's own characters alone", () => {
    const dir = makeTempDir();
    const cite = "\uE200cite\uE202turn0search1\uE201";
    writeJson(dir, "conversations.json", [
      linearChatgpt("cited", [
        said("user", ["~/menu \uF219 git status"]),
        said("assistant", [`Open daily ${cite}`], {
          content_references: [{ matched_text: cite, alt: "([menu](https://harbour.example/))" }]
        })
      ])
    ]);
    const bundle = readImport({ kind: "paths", paths: [dir] });
    expect(bundle.conversations[0]?.messages.map((m) => m.text)).toEqual([
      "~/menu \uF219 git status",
      "Open daily ([menu](https://harbour.example/))"
    ]);
  });

  it("keeps the turn of a picture sent alone and counts what stays behind", () => {
    const dir = makeTempDir();
    const picture = { content_type: "image_asset_pointer", asset_pointer: "sediment://demo" };
    writeJson(dir, "conversations.json", [
      linearChatgpt("pictures", [
        said("user", [picture], {
          attachments: [{ name: "harbour.jpg", mime_type: "image/jpeg" }]
        }),
        said("assistant", ["A harbour."]),
        said("user", ["And this?"], {
          attachments: [{ name: "menu.pdf", mime_type: "application/pdf" }]
        })
      ])
    ]);
    writeJson(dir, "group_chats.json", { chats: [{ id: "g1", messages: [] }] });
    writeJson(dir, "codex.json", [
      { id: "t1", turns: [] },
      { id: "t2", turns: [] }
    ]);
    const bundle = readImport({ kind: "paths", paths: [dir] });
    expect(bundle.conversations[0]?.messages.map((m) => m.text)).toEqual([
      "[harbour.jpg]",
      "A harbour.",
      "And this?"
    ]);
    expect(leftOutOf(bundle)).toEqual({ images: 1, files: 1, chats: 3 });
  });

  it("names a project after its most recent titled chat when the export has only its id", () => {
    const dir = makeTempDir();
    const inProject = (id: string, title: string | null, update: number) =>
      branchedChatgpt(id, {
        title,
        update_time: update,
        conversation_template_id: "g-p-demo1"
      });
    writeJson(dir, "conversations.json", [
      inProject("c1", "Garden beds", 1_700_000_100),
      inProject("c2", "Harbour menu", 1_700_000_900),
      inProject("c3", null, 1_700_001_000)
    ]);
    const { projects } = readImport({ kind: "paths", paths: [dir] });
    expect(projects.map((p) => [p.id, p.name, p.nameFromChat])).toEqual([
      ["g-p-demo1", "Harbour menu", true]
    ]);
  });

  it("finds custom instructions in a settings file that lists accounts", () => {
    const dir = makeTempDir();
    writeJson(dir, "conversations.json", [branchedChatgpt("c1")]);
    writeJson(dir, "user_settings.json", [
      { settings: {} },
      { custom_instructions: { about_model_message: "Be brief." } }
    ]);
    expect(readImport({ kind: "paths", paths: [dir] }).profile).toEqual({
      responseInstructions: "Be brief."
    });
  });

  it("has no projects when the archive carries no project info", () => {
    const dir = makeTempDir();
    writeJson(dir, "conversations.json", [branchedChatgpt("c1")]);
    expect(readImport({ kind: "paths", paths: [dir] }).projects).toEqual([]);
  });
});

function makeTempDir(): string {
  return makeTempDirSync("mokun-import-");
}

describe("Claude export", () => {
  const conversation = (uuid: string, project?: string) => ({
    uuid,
    name: `Chat ${uuid}`,
    created_at: "2024-05-01T10:00:00Z",
    updated_at: "2024-05-01T11:00:00Z",
    ...(project ? { project_uuid: project } : {}),
    chat_messages: [
      { sender: "human", text: "Hello from Mara", created_at: "2024-05-01T10:00:00Z" },
      {
        sender: "assistant",
        text: "",
        content: [
          { type: "thinking", text: "hidden thoughts" },
          { type: "text", text: "Hi Mara" }
        ],
        created_at: "2024-05-01T10:00:05Z"
      }
    ]
  });

  it("merges a split export, groups projects with documents and reads the memory file", () => {
    const dir = makeTempDir();
    const first = writeZip(dir, "part1.zip", {
      "conversations.json": [conversation("a", "p1"), conversation("b")],
      "projects.json": [
        {
          uuid: "p1",
          name: "Garden plan",
          prompt_template: "Answer as a gardener.",
          docs: [{ filename: "beds.md", content: "Bed one holds beans." }]
        }
      ],
      "memories.json": [
        {
          conversations_memory: "- Mara grows beans\n- Mara dislikes slugs",
          project_memories: { p1: "The garden has four beds" }
        }
      ]
    });
    const second = writeZip(dir, "part2.zip", {
      "conversations.json": [conversation("b"), conversation("c")]
    });
    const bundle = readImport({ kind: "paths", paths: [first, second] });
    expect(bundle.app).toBe("claude");
    expect(bundle.projects).toHaveLength(1);
    expect(bundle.projects[0]).toMatchObject({
      name: "Garden plan",
      instructions: "Answer as a gardener.",
      files: [{ name: "beds.md", text: "Bed one holds beans." }]
    });
    expect(bundle.projects[0]?.conversations.map((c) => c.id)).toEqual(["a"]);
    expect(bundle.conversations.map((c) => c.id).sort()).toEqual(["b", "c"]);
    expect(bundle.conversations[0]?.messages[1]?.text).toBe("Hi Mara");
    expect(bundle.memories.map((m) => [m.text, m.projectId])).toEqual([
      ["Mara grows beans", undefined],
      ["Mara dislikes slugs", undefined],
      ["The garden has four beds", "p1"]
    ]);
  });
});

describe("Open WebUI, LibreChat and LM Studio", () => {
  it("prefers the history branch of an Open WebUI chat", () => {
    const dir = makeTempDir();
    writeJson(dir, "chats.json", [
      {
        id: "w1",
        title: "Pasta",
        created_at: 1_700_000_000,
        updated_at: 1_700_000_100,
        chat: {
          messages: [{ role: "user", content: "FLAT LIST" }],
          history: {
            currentId: "m3",
            messages: {
              m1: {
                role: "user",
                content: "How long to boil pasta?",
                parentId: null,
                timestamp: 1_700_000_001
              },
              m2: { role: "assistant", content: "DISCARDED", parentId: "m1" },
              m3: {
                role: "assistant",
                content: "Nine minutes.",
                parentId: "m1",
                timestamp: 1_700_000_005
              }
            }
          }
        }
      }
    ]);
    const bundle = readImport({ kind: "paths", paths: [dir] });
    expect(bundle.app).toBe("open-webui");
    expect(bundle.conversations[0]?.messages.map((m) => m.text)).toEqual([
      "How long to boil pasta?",
      "Nine minutes."
    ]);
  });

  it("reads a LibreChat export tolerant of missing fields", () => {
    const dir = makeTempDir();
    writeJson(dir, "convo.json", {
      conversationId: "l1",
      title: "Chess",
      messages: [
        {
          messageId: "x1",
          parentMessageId: "root",
          isCreatedByUser: true,
          text: "Opening ideas?",
          createdAt: "2024-02-01T10:00:00Z"
        },
        {
          messageId: "x2",
          parentMessageId: "x1",
          sender: "Assistant",
          text: "Try the Italian.",
          createdAt: "2024-02-01T10:00:09Z"
        },
        {
          messageId: "x3",
          parentMessageId: "x1",
          sender: "Assistant",
          text: "Older sibling",
          createdAt: "2024-02-01T10:00:02Z"
        }
      ]
    });
    const bundle = readImport({ kind: "paths", paths: [dir] });
    expect(bundle.app).toBe("librechat");
    expect(bundle.conversations[0]?.messages.map((m) => m.text)).toEqual([
      "Opening ideas?",
      "Try the Italian."
    ]);
  });

  it("reads an LM Studio folder, picks the selected version and skips unknown files", () => {
    const dir = makeTempDir();
    const version = (role: string, text: string) => ({ role, content: [{ type: "text", text }] });
    writeJson(dir, "1700000000000.conversation.json", {
      name: "Local notes",
      createdAt: 1_700_000_000_000,
      messages: [
        { versions: [version("user", "Summarize my notes")], currentlySelected: 0 },
        {
          versions: [version("assistant", "first try"), version("assistant", "second try")],
          currentlySelected: 1
        }
      ]
    });
    writeJson(dir, "config.json", { unrelated: true });
    const bundle = readImport({ kind: "paths", paths: [dir] });
    expect(bundle.app).toBe("lmstudio");
    expect(bundle.conversations).toHaveLength(1);
    expect(bundle.conversations[0]?.messages.map((m) => m.text)).toEqual([
      "Summarize my notes",
      "second try"
    ]);
  });
});

describe("detection and failure", () => {
  it("decides from structure only", () => {
    const dir = makeTempDir();
    const file = writeJson(dir, "whatever-name.json", [{ chat_messages: [] }]);
    const { files } = readImportPaths([file]);
    expect(detectFormat(files).app).toBe("claude");
  });

  it("refuses unknown structure and unreadable paths without throwing for single bad files", () => {
    const dir = makeTempDir();
    const unknown = writeJson(dir, "a.json", { hello: "world" });
    expect(() => readImport({ kind: "paths", paths: [unknown] })).toThrow(ImportReadError);
    expect(() => readImport({ kind: "paths", paths: [path.join(dir, "missing.zip")] })).toThrow(
      /could not be read/
    );
  });

  it("counts a broken file of an archive and reads the rest", () => {
    const dir = makeTempDir();
    const target = path.join(dir, "export.zip");
    fs.writeFileSync(
      target,
      zipSync({
        "Conversations\\conversations-000.json": strToU8(JSON.stringify([branchedChatgpt("c1")])),
        "Conversations/conversations-001.json": strToU8('[{"mapping": '),
        "__MACOSX/._conversations-000.json": strToU8("not json"),
        "Conversations/photo.dat": new Uint8Array(64)
      })
    );
    const bundle = readImport({ kind: "paths", paths: [target] });
    expect(bundle.conversations.map((c) => c.id)).toEqual(["c1"]);
    expect(bundle.skipped).toBe(1);
  });

  it("reads a pasted list with the app the client named", () => {
    const bundle = readImport({ kind: "paste", text: "- Mara likes tea", app: "gemini" });
    expect(bundle.app).toBe("gemini");
    expect(bundle.memories.map((m) => m.text)).toEqual(["Mara likes tea"]);
  });
});
