import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  RESEARCH_NOTES_MAX_BYTES,
  RESEARCH_NOTES_REL,
  appendWebResearchNotes,
  resolveResearchNotesPath,
  writeResearchRunReport
} from "./web-research-ledger.js";
import { makeTempDir } from "@mokun/core/test-support";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { runWithToolContextBudget } from "../../utils/tool-call-context.js";

describe("appendWebResearchNotes", () => {
  it("creates and appends structured research notes", async () => {
    const workspaceRoot = await makeTempDir("mokun-research-");
    await appendWebResearchNotes({
      workspaceRoot,
      url: "https://example.test/copilot",
      goal: "pros and cons",
      excerpt: "- Pro: integrated with Microsoft 365\n- Con: licensing cost",
      rawContent: "x".repeat(8_000)
    });

    const notes = await readFile(path.join(workspaceRoot, RESEARCH_NOTES_REL), "utf8");
    expect(notes).toContain("https://example.test/copilot");
    expect(notes).toContain("pros and cons");
    expect(notes).toContain("integrated with Microsoft 365");
    expect(notes).toContain("Full page archive:");
  });
});

describe("research notes rotation", () => {
  it("rotates an oversized ledger into an archive and keeps appending", async () => {
    const root = await makeTempDir("mokun-ledger-");
    const bigExcerpt = "x".repeat(Math.floor(RESEARCH_NOTES_MAX_BYTES / 2));

    await appendWebResearchNotes({
      workspaceRoot: root,
      url: "https://example.com/one",
      goal: "g",
      excerpt: bigExcerpt
    });
    await appendWebResearchNotes({
      workspaceRoot: root,
      url: "https://example.com/two",
      goal: "g",
      excerpt: bigExcerpt
    });
    // Third append pushes past the cap → rotation must trigger.
    await appendWebResearchNotes({
      workspaceRoot: root,
      url: "https://example.com/three",
      goal: "g",
      excerpt: "small final note"
    });

    // Rotation triggered on the second append (2 × half-cap > cap): the
    // first entry lives in the archive, the ledger stays under the cap and
    // carries the newer entries plus the archive pointer.
    const notes = await readFile(path.join(root, RESEARCH_NOTES_REL), "utf8");
    expect(notes.length).toBeLessThan(RESEARCH_NOTES_MAX_BYTES);
    expect(notes).toContain("rotated to");
    expect(notes).toContain("https://example.com/two");
    expect(notes).toContain("https://example.com/three");
    expect(notes).not.toContain("https://example.com/one");

    const dir = await readdir(path.join(root, ".mokun/research"));
    const archive = dir.find((name) => name.includes("archive"));
    expect(archive).toBeTruthy();
    const archived = await readFile(path.join(root, ".mokun/research", archive!), "utf8");
    expect(archived).toContain("https://example.com/one");
  });
});

describe("research notes path confinement", () => {
  const note = { url: "https://example.test/x", goal: "g", excerpt: "finding" };

  it("accepts .md files inside .mokun/research, workspace-relative or absolute", async () => {
    const root = await makeTempDir("mokun-ledger-path-");
    expect(resolveResearchNotesPath(root).rel).toBe(RESEARCH_NOTES_REL);
    expect(resolveResearchNotesPath(root, ".mokun/research/topic/ai.md").rel).toBe(
      ".mokun/research/topic/ai.md"
    );
    expect(resolveResearchNotesPath(root, path.join(root, ".mokun/research/abs.md")).rel).toBe(
      ".mokun/research/abs.md"
    );
  });

  it("resolves a bare .md file name into .mokun/research/", async () => {
    const root = await makeTempDir("mokun-ledger-path-");
    expect(resolveResearchNotesPath(root, "mac-quellen.md").rel).toBe(
      ".mokun/research/mac-quellen.md"
    );
    expect(resolveResearchNotesPath(root, "メモ.md").rel).toBe(".mokun/research/メモ.md");
    expect(resolveResearchNotesPath(root, ".mokun/research/x.md").rel).toBe(".mokun/research/x.md");
  });

  it.each([
    "package-lock.json",
    ".git/config",
    ".github/workflows/ci.md",
    "src/app.ts",
    "notes.txt",
    ".md",
    "..md/../x.md",
    ".mokun/research/notes.txt",
    ".mokun/research/../checkpoints/x.md",
    "../outside.md",
    "/etc/notes.md"
  ])("refuses %s", async (notesPath) => {
    const root = await makeTempDir("mokun-ledger-path-");
    expect(() => resolveResearchNotesPath(root, notesPath)).toThrow(/\.mokun\/research\//);
  });

  it("never writes a refused path, so a lockfile survives", async () => {
    const root = await makeTempDir("mokun-ledger-path-");
    await writeFile(path.join(root, "package-lock.json"), '{"lockfileVersion":3}', "utf8");
    await expect(
      appendWebResearchNotes({ workspaceRoot: root, ...note, notesPath: "package-lock.json" })
    ).rejects.toThrow(/\.mokun\/research\//);
    expect(await readFile(path.join(root, "package-lock.json"), "utf8")).toBe(
      '{"lockfileVersion":3}'
    );
  });

  it("refuses a symlinked notes file pointing elsewhere in the workspace", async () => {
    const root = await makeTempDir("mokun-ledger-path-");
    await mkdir(path.join(root, ".mokun/research"), { recursive: true });
    await mkdir(path.join(root, "src"));
    await writeFile(path.join(root, "src/app.ts"), "export {};\n", "utf8");
    await symlink(path.join(root, "src/app.ts"), path.join(root, ".mokun/research/link.md"));
    expect(() => resolveResearchNotesPath(root, ".mokun/research/link.md")).toThrow();
    expect(await readFile(path.join(root, "src/app.ts"), "utf8")).toBe("export {};\n");
  });

  it("refuses a symlinked research folder escaping the workspace", async () => {
    const root = await makeTempDir("mokun-ledger-path-");
    const outside = await makeTempDir("mokun-ledger-outside-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await symlink(outside, path.join(root, ".mokun/research"));
    await expect(appendWebResearchNotes({ workspaceRoot: root, ...note })).rejects.toThrow();
    expect(await readdir(outside)).toEqual([]);
  });

  it("refuses a symlinked .mokun folder pointing back into the workspace", async () => {
    const root = await makeTempDir("mokun-ledger-path-");
    await mkdir(path.join(root, "src/research"), { recursive: true });
    await symlink(path.join(root, "src"), path.join(root, ".mokun"));
    expect(() => resolveResearchNotesPath(root)).toThrow();
    await expect(
      writeResearchRunReport({ workspaceRoot: root, topic: "t", markdown: "# report" })
    ).rejects.toThrow();
  });

  it("rotates a custom uppercase .MD ledger into a separate archive", async () => {
    const root = await makeTempDir("mokun-ledger-path-");
    const notesPath = ".mokun/research/TOPIC.MD";
    const big = "y".repeat(RESEARCH_NOTES_MAX_BYTES);
    await appendWebResearchNotes({ workspaceRoot: root, ...note, excerpt: big, notesPath });
    await appendWebResearchNotes({
      workspaceRoot: root,
      ...note,
      url: "https://example.test/next",
      notesPath
    });
    const dir = await readdir(path.join(root, ".mokun/research"));
    const archive = dir.find((name) => name.startsWith("TOPIC-archive-"));
    expect(archive).toMatch(/\.md$/);
    const notes = await readFile(path.join(root, notesPath), "utf8");
    expect(notes).toContain("rotated to");
    expect(notes).toContain("https://example.test/next");
    const archived = await readFile(path.join(root, ".mokun/research", archive!), "utf8");
    expect(archived).toContain(big);
  });
});

describe("research notes rotation follows the live window", () => {
  async function rotatesAfter(tokens: number | undefined, entryBytes: number): Promise<boolean> {
    const root = await makeTempDir("mokun-ledger-window-");
    const write = async (url: string) => {
      const append = () =>
        appendWebResearchNotes({
          workspaceRoot: root,
          url,
          goal: "g",
          excerpt: "x".repeat(entryBytes)
        });
      await (tokens === undefined ? append() : runWithToolContextBudget(tokens, append));
    };
    await write("https://example.com/one");
    await write("https://example.com/two");
    await write("https://example.com/three");
    const dir = await readdir(path.join(root, ".mokun/research"));
    return dir.some((name) => name.includes("archive"));
  }

  it("rotates at the default cap without a window and at the default window", async () => {
    // Three entries of 40 % of the cap: the third does not fit.
    const entry = Math.floor(RESEARCH_NOTES_MAX_BYTES * 0.4);
    expect(await rotatesAfter(undefined, entry)).toBe(true);
    expect(await rotatesAfter(DEFAULT_MAX_CONTEXT_TOKENS, entry)).toBe(true);
    // A third of the cap per entry: three fit.
    expect(
      await rotatesAfter(DEFAULT_MAX_CONTEXT_TOKENS, Math.floor(RESEARCH_NOTES_MAX_BYTES / 3.5))
    ).toBe(false);
  });

  it("keeps a bigger ledger in a doubled window and rotates sooner in a halved one", async () => {
    const entry = Math.floor(RESEARCH_NOTES_MAX_BYTES * 0.4);
    expect(await rotatesAfter(DEFAULT_MAX_CONTEXT_TOKENS * 2, entry)).toBe(false);
    const small = Math.floor(RESEARCH_NOTES_MAX_BYTES / 3.5);
    expect(await rotatesAfter(DEFAULT_MAX_CONTEXT_TOKENS / 2, small)).toBe(true);
  });
});

describe("research run report names", () => {
  async function slugOf(topic: string): Promise<string> {
    const root = await makeTempDir("mokun-run-report-");
    const rel = await writeResearchRunReport({ workspaceRoot: root, topic, markdown: "# report" });
    return path.posix.basename(rel, ".md").replace(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-/, "");
  }

  it("keeps whole words only, so no word in the name is cut in half", async () => {
    expect(await slugOf("MacBook Air M5 und MacBook Pro M5 Preis und Akkulaufzeit Vergleich")).toBe(
      "macbook-air-m5-und-macbook-pro"
    );
    expect(await slugOf("Café Übersicht: Öffnungszeiten")).toBe("cafe-ubersicht-offnungszeiten");
  });

  it("names a topic of one long unbroken word and an empty topic", async () => {
    const japanese = await slugOf("東京の桜の開花予想と見頃の時期について詳しく調べる");
    expect(japanese.length).toBeGreaterThan(0);
    expect([...japanese].length).toBeLessThanOrEqual(32);
    expect(await slugOf("?!")).toBe("research");
  });
});
