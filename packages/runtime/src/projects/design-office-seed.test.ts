import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readLineage } from "../tools/artifact/artifact-lineage.js";
import { isDesignSeedablePage } from "../chat/chat-files.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { isDeckStagePage } from "../tools/artifact/artifact-export.js";
import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { seedDesignFromChatPage, seedDesignFromWorkspacePage } from "./design-chat-seed.js";
import { readDeckSlideNotes } from "../tools/artifact/design-deck-notes.js";
import { DesignRefusalError } from "../design/design-error.js";
import { deckFromPresentation } from "../design/design-office-deck.js";
import { resetDesignPackCacheForTests } from "../design/design-pack.js";
import {
  buildSlideDeck,
  pic,
  para,
  sp,
  type DeckSpec
} from "../design/fixtures/office/build-slide-deck.js";

const STAGE = readFileSync(
  new URL("../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);

const NOTES_NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

/** A notes page whose body placeholder holds `lines`, beside the slide image and slide number placeholders it never reads. */
const notesPage = (lines: string[]): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes ${NOTES_NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${sp({ id: 2, name: "Slide Image", ph: { type: "sldImg" } })}${sp({ id: 3, name: "Notes", ph: { type: "body", idx: 1 }, paragraphs: lines.map((line) => para(line)).join("") })}${sp({ id: 4, name: "Number", ph: { type: "sldNum", idx: 5 }, paragraphs: para("1") })}</p:spTree></p:cSld></p:notes>`;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const BOX = { x: 609_600, y: 1_600_000, cx: 4_000_000, cy: 2_000_000 };

/** "Harbor Light Sample": a title slide with notes, a slide with a PNG and an EMF picture, and a hidden slide. */
const SPEC: DeckSpec = {
  layouts: [{ name: "Title and Content" }],
  parts: {
    "ppt/notesSlides/notesSlide1.xml": notesPage(["Open with the harbor story", "Pause here"]),
    "ppt/media/pier.png": PNG,
    "ppt/media/logo.emf": new Uint8Array([1, 0, 0, 0])
  },
  slides: [
    {
      layout: 1,
      rels: [["rId2", "notesSlide", "../notesSlides/notesSlide1.xml"]],
      shapes: sp({ name: "Title", ph: { type: "title" }, paragraphs: para("Harbor Light") })
    },
    {
      layout: 1,
      rels: [
        ["rId3", "image", "../media/pier.png"],
        ["rId4", "image", "../media/logo.emf"]
      ],
      shapes:
        sp({ name: "Title", ph: { type: "title" }, paragraphs: para("North pier") }) +
        pic({ name: "Pier", embed: "rId3", box: BOX, alt: "The pier" }) +
        pic({ name: "Logo", embed: "rId4", box: { ...BOX, y: 4_000_000 }, alt: "The logo" })
    },
    {
      layout: 1,
      hidden: true,
      shapes: sp({ name: "Title", ph: { type: "title" }, paragraphs: para("Backup") })
    }
  ]
};

const dirs: string[] = [];
function tempDir(): string {
  const dir = makeTempDirSync("mokun-office-seed-");
  dirs.push(dir);
  return dir;
}

function write(file: string, content: string | Uint8Array): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** A staged pack that holds the deck skill and the stage the real pack stages with it. */
function stagePack(): string {
  const dir = tempDir();
  write(
    path.join(dir, "index.json"),
    JSON.stringify({ outputTypes: { deck: { skill: "design-deck" } } })
  );
  write(path.join(dir, "skills", "design-deck", "SKILL.md"), "# deck\n");
  write(path.join(dir, "skills", "design-deck", "references", "deck-stage.html"), STAGE);
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetDesignPackCacheForTests();
});

describe("deckFromPresentation", () => {
  it("writes a deck page: one section per shown slide with its id, notes and pictures", async () => {
    const pkg = await OoxmlPackage.open(buildSlideDeck(SPEC));
    const deck = deckFromPresentation(pkg, { stage: STAGE, title: "Harbor <Light>" });

    expect(deck.slides).toBe(2);
    expect(isDeckStagePage(deck.html)).toBe(true);
    expect(deck.html).toContain("<title>Harbor &lt;Light&gt;</title>");
    const slides = readDeckSlideNotes(deck.html);
    expect(slides.map((slide) => [slide.id, slide.notes])).toEqual([
      ["slide-256", "Open with the harbor story\nPause here"],
      ["slide-257", ""]
    ]);
    expect(deck.html).toContain("North pier");
    expect(deck.html).not.toContain("Backup");
    expect(deck.html).toContain('data-layout="Title and Content"');
    // The notes page's slide image and number placeholders are not notes.
    expect(deck.html).not.toContain("Slide Image");
    expect([...deck.media.keys()]).toEqual(["media/pier.png"]);
    expect(deck.html).toContain('src="media/pier.png"');
    expect(deck.html).not.toContain("logo.emf");
    expect(deck.html.match(/data-image-slot/g)).toHaveLength(1);
  });

  it("refuses a presentation without shown slides", async () => {
    const pkg = await OoxmlPackage.open(
      buildSlideDeck({
        layouts: [{ name: "Blank" }],
        slides: [{ layout: 1, shapes: "", hidden: true }]
      })
    );
    expect(() => deckFromPresentation(pkg, { stage: STAGE, title: "Empty" })).toThrow(/no slides/);
  });
});

describe("seeding a design from a PowerPoint file", () => {
  function setup() {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const chatRoot = tempDir();
    const designRoot = tempDir();
    write(
      path.join(
        chatSessionRoot(chatRoot, "sess-a"),
        "artifacts",
        "pier-review",
        "Harbor Deck.pptx"
      ),
      buildSlideDeck(SPEC)
    );
    return { chatRoot, designRoot };
  }

  const seed = (chatRoot: string, designRoot: string, ref: string) =>
    seedDesignFromChatPage({
      projectRoots: [chatRoot],
      sessionId: "sess-a",
      ref,
      sourceProjectId: "marketing-1",
      designProjectId: "deck-2",
      designRoot,
      designSessionId: "sess-d"
    });

  it("copies a chat's .pptx as a deck page with its pictures and a lineage", () => {
    const { chatRoot, designRoot } = setup();

    const result = seed(chatRoot, designRoot, "artifacts/pier-review/Harbor Deck.pptx");

    expect(result).toMatchObject({
      title: "Harbor Deck",
      outputType: "deck",
      ref: "artifacts/Harbor Deck/Harbor Deck.html",
      source: {
        kind: "chat",
        projectId: "marketing-1",
        sessionId: "sess-a",
        ref: "artifacts/pier-review/Harbor Deck.pptx"
      }
    });
    const dest = path.join(chatSessionRoot(designRoot, "sess-d"), "artifacts", "Harbor Deck");
    const page = readFileSync(path.join(dest, "Harbor Deck.html"), "utf8");
    expect(isDeckStagePage(page)).toBe(true);
    expect(existsSync(path.join(dest, "media", "pier.png"))).toBe(true);
    expect(readLineage(dest)).toMatchObject({
      source: { kind: "chat", ref: "artifacts/pier-review/Harbor Deck.pptx" },
      target: { kind: "design", projectId: "deck-2", sessionId: "sess-d" },
      base: { hash: expect.stringMatching(/^[0-9a-f]{64}$/) }
    });
  });

  it("copies a workspace .pptx with a workspace lineage", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const workspace = tempDir();
    const designRoot = tempDir();
    write(path.join(workspace, "docs", "review.pptx"), buildSlideDeck(SPEC));

    const result = seedDesignFromWorkspacePage({
      workspaceRoot: workspace,
      page: "docs/review.pptx",
      designProjectId: "deck-2",
      designRoot,
      designSessionId: "sess-d"
    });

    expect(result).toMatchObject({
      outputType: "deck",
      ref: "artifacts/review/review.html",
      source: { kind: "workspace", path: path.resolve(workspace), ref: "docs/review.pptx" }
    });
    const dest = path.join(chatSessionRoot(designRoot, "sess-d"), "artifacts", "review");
    expect(readLineage(dest)?.source).toMatchObject({ kind: "workspace", ref: "docs/review.pptx" });
  });

  it("refuses with a typed failure and writes nothing for a file it cannot convert", () => {
    const { chatRoot, designRoot } = setup();
    const chat = chatSessionRoot(chatRoot, "sess-a");
    write(path.join(chat, "artifacts", "broken.pptx"), "not a zip");
    write(
      path.join(chat, "artifacts", "macro.pptx"),
      buildSlideDeck({
        ...SPEC,
        parts: { ...SPEC.parts, "ppt/vbaProject.bin": new Uint8Array([1]) }
      })
    );
    const codeOf = (ref: string): string | undefined => {
      try {
        seed(chatRoot, designRoot, ref);
      } catch (error) {
        return error instanceof DesignRefusalError ? error.refusal.code : "thrown";
      }
      return undefined;
    };

    expect(codeOf("artifacts/broken.pptx")).toBe("presentation_not_opened");
    expect(codeOf("artifacts/macro.pptx")).toBe("import_unsupported");
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", "");
    expect(codeOf("artifacts/pier-review/Harbor Deck.pptx")).toBe("presentation_not_opened");
    expect(existsSync(path.join(chatSessionRoot(designRoot, "sess-d"), "artifacts"))).toBe(false);
  });

  it("is a page Design can take only under a chat's artifacts", () => {
    expect(isDesignSeedablePage("artifacts/deck.pptx", "session")).toBe(true);
    expect(isDesignSeedablePage("artifacts/a/Deck.PPTX", "session")).toBe(true);
    expect(isDesignSeedablePage("uploads/deck.pptx", "session")).toBe(false);
    expect(isDesignSeedablePage("library/deck.pptx", "library")).toBe(false);
    expect(isDesignSeedablePage("artifacts/deck.potx", "session")).toBe(false);
  });
});
