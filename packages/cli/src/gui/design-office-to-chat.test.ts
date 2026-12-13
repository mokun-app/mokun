import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { createChatProject } from "./chat-project-admin.js";
import { findChatProject, readChatProjectIndex } from "./chat-project-index.js";
import { openInDesign, openRepoInDesign } from "./design-to-chat.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = makeTempDirSync("mokun-office-to-chat-");
  dirs.push(dir);
  return dir;
}

function write(file: string, content: string | Uint8Array): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** A pack with the deck skill and a stage that opens a deck page. */
function stagePack(): string {
  const dir = tempDir();
  write(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { auto: { skill: "design-auto" }, deck: { skill: "design-deck" } }
    })
  );
  write(path.join(dir, "skills", "design-deck", "SKILL.md"), "# deck\n");
  write(
    path.join(dir, "skills", "design-deck", "references", "deck-stage.html"),
    "<!doctype html>\n<html>\n<head>\n<title>Deck title</title>\n</head>\n<body>\n<div data-deck>\n"
  );
  return dir;
}

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** An invented one-slide presentation ("Quay Review") that carries no layout or master of its own. */
function presentation(): Uint8Array {
  const slide = `<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Headline"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="609600" y="609600"/><a:ext cx="6000000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Quay Review</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  const rels = (target: string, type: string, id: string) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/></Relationships>`;
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'
    ),
    "_rels/.rels": strToU8(rels("ppt/presentation.xml", "officeDocument", "rId1")),
    "ppt/presentation.xml": strToU8(
      `<p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`
    ),
    "ppt/_rels/presentation.xml.rels": strToU8(rels("slides/slide1.xml", "slide", "rId1")),
    "ppt/slides/slide1.xml": strToU8(slide)
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a PowerPoint file into Design", () => {
  function setup() {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const chat = createChatProject(configDir, { name: "Marketing" });
    write(
      path.join(chat.workspaceRoot, "chats", "sess-a", "artifacts", "quay", "quay.pptx"),
      presentation()
    );
    return { configDir, chat };
  }

  const input = (chat: { workspaceRoot: string }, extra: Record<string, unknown> = {}) => ({
    sessionId: "sess-a",
    projectRoots: [chat.workspaceRoot],
    ref: "artifacts/quay/quay.pptx",
    ...extra
  });

  it("makes a deck design from a chat's .pptx and offers it again for the same file", () => {
    const { configDir, chat } = setup();

    const result = openInDesign(configDir, input(chat));

    expect(result.success).toBe(true);
    const project = result.project!;
    expect(project.name).toBe("quay");
    expect(project.design).toMatchObject({
      outputType: "deck",
      origin: { kind: "chat", projectId: chat.id, ref: "artifacts/quay/quay.pptx" }
    });
    // Opening sends nothing on its own: the user's first message starts the work.
    expect(project.pendingBrief).toBeUndefined();
    const record = findChatProject(configDir, project.id)!;
    const page = path.join(
      record.rootPath,
      "chats",
      record.seedSessionId!,
      "artifacts",
      "quay",
      "quay.html"
    );
    expect(readFileSync(page, "utf8")).toContain("Quay Review");
    expect(openInDesign(configDir, input(chat))).toMatchObject({
      success: true,
      existingDesignId: project.id
    });
    expect(
      openInDesign(configDir, input(chat, { duplicate: true })).existingDesignId
    ).toBeUndefined();
  });

  it("answers a typed failure and leaves no design behind for a file it cannot convert", () => {
    const { configDir, chat } = setup();
    write(
      path.join(chat.workspaceRoot, "chats", "sess-a", "artifacts", "quay", "broken.pptx"),
      "not a zip"
    );

    const result = openInDesign(configDir, input(chat, { ref: "artifacts/quay/broken.pptx" }));

    expect(result).toMatchObject({ success: false, code: "presentation_not_opened" });
    expect(readChatProjectIndex(configDir).projects.filter((p) => p.design)).toHaveLength(0);
  });

  it("makes a deck design from a workspace .pptx without touching the workspace", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const repo = path.join(tempDir(), "harbor");
    write(path.join(repo, "docs", "quay.pptx"), presentation());

    const result = openRepoInDesign(configDir, { workspaceRoot: repo, seedPage: "docs/quay.pptx" });

    expect(result.success).toBe(true);
    expect(result.project!.design).toMatchObject({
      outputType: "deck",
      origin: { kind: "workspace", path: repo, ref: "docs/quay.pptx" }
    });
    expect(result.project!.pendingBrief).toBeUndefined();
    expect(existsSync(path.join(repo, ".mokun"))).toBe(false);
    expect(
      openRepoInDesign(configDir, { workspaceRoot: repo, seedPage: "docs/quay.pptx" })
        .existingDesignId
    ).toBe(result.project!.id);
  });
});
