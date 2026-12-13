import { stat } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { handleDocumentTool } from "./document-tool-handlers.js";
import { makeTempDir } from "@mokun/core/test-support";
import { officeSidecarPath } from "../../office-sidecar.js";
import { observedToolResultsFrom, runWithObservedToolResults } from "../../tool-call-context.js";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-doc-tool-");
}

describe("create_document handler", () => {
  it("warns about figures in the document that the user never gave, and about nothing else", async () => {
    const root = await tmpRoot();
    const history = [
      {
        role: "user",
        content:
          "Quartalsbericht Stadtbibliothek: 12.400 Ausleihen (+8 %), 310 neue Mitglieder, 18.000 € Budget."
      }
    ];
    const run = (blocks: unknown[]) =>
      runWithObservedToolResults(
        () => observedToolResultsFrom(history),
        async () =>
          JSON.parse(
            (await handleDocumentTool(
              "create_document",
              root,
              { title: "Bericht", path: "documents/bericht.docx", blocks },
              {}
            ))!
          ) as { success: boolean; warning?: string }
      );
    const invented = await run([
      { paragraph: "12.400 Ausleihen im Quartal, 8 % mehr." },
      {
        table: {
          columns: ["Kennzahl", "Wert"],
          rows: [
            ["Besuche gesamt", "18.500"],
            ["Besucher", "600"]
          ]
        }
      }
    ]);
    expect(invented.success).toBe(true);
    expect(invented.warning).toContain("Figures nobody gave: 18.500, 600");
    const honest = await run([{ paragraph: "12.400 Ausleihen im Quartal, 8 % mehr." }]);
    expect(honest.warning ?? "").not.toContain("Figures nobody gave");
  });

  it("writes a docx under artifacts/ with a derived filename", async () => {
    const root = await tmpRoot();
    const written: string[] = [];
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          format: "docx",
          title: "Preisliste 2026",
          blocks: [{ table: { columns: ["A"], rows: [["1"]] } }]
        },
        { checkpointManager: { recordBeforeWrite: (p) => written.push(p) } }
      ))!
    ) as { success: boolean; path: string; bytes: number };

    expect(result.success).toBe(true);
    expect(result.path).toBe("artifacts/documents/Preisliste 2026.docx");
    expect(result.bytes).toBeGreaterThan(1_000);
    expect(written).toContain(result.path);
    const file = await stat(path.join(root, result.path));
    expect(file.size).toBe(result.bytes);
  });

  it("keeps the spec in hidden .mokun/specs/ so the folder shows only the deliverable", async () => {
    const root = await tmpRoot();
    const written: string[] = [];
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        { title: "Bericht", path: "documents/bericht.docx", blocks: [{ paragraph: "Text." }] },
        { checkpointManager: { recordBeforeWrite: (p) => written.push(p) } }
      ))!
    ) as { success: boolean; path: string; writtenPaths: string[] };

    expect(result.writtenPaths).toEqual([result.path]);
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(path.join(root, "artifacts/documents"))).toEqual([
      ".mokun",
      "bericht.docx"
    ]);
    expect(written).toContain("artifacts/documents/.mokun/specs/bericht.docx.office.json");
  });

  // Live eval 2026-10-06: told only the new path, the model moved the thesis back out of artifacts/.
  it("says where a named path landed when it was placed under artifacts/", async () => {
    const root = await tmpRoot();
    const create = async (args: Record<string, unknown>) =>
      JSON.parse(
        (await handleDocumentTool(
          "create_document",
          root,
          { title: "Arbeit", blocks: [{ paragraph: "Text." }], ...args },
          {}
        ))!
      ) as {
        path: string;
        path_redirected?: { from: string; to: string; via: string };
      };
    const named = await create({ path: "hausarbeit.docx" });
    expect(named.path).toBe("artifacts/hausarbeit.docx");
    expect(named.path_redirected).toEqual({
      from: "hausarbeit.docx",
      to: "artifacts/hausarbeit.docx",
      via: "artifacts"
    });
    expect((await create({ path: "artifacts/documents/b.docx" })).path_redirected).toBeUndefined();
    expect((await create({})).path_redirected).toBeUndefined();
  });

  it("reads a legacy <file>.spec.json neighbour and retires it on the next save", async () => {
    const root = await tmpRoot();
    const call = async (args: Record<string, unknown>, written: string[] = []) =>
      JSON.parse(
        (await handleDocumentTool("create_document", root, args, {
          checkpointManager: { recordBeforeWrite: (p) => written.push(p) }
        }))!
      ) as { success: boolean; path: string; inventory: Array<{ preview: string }> };
    const created = await call({
      title: "Alt",
      path: "documents/alt.docx",
      blocks: [{ paragraph: "Eins" }]
    });
    const abs = path.join(root, created.path);
    const { rename } = await import("node:fs/promises");
    const { existsSync } = await import("node:fs");
    await rename(officeSidecarPath(abs), `${abs}.spec.json`);

    const written: string[] = [];
    const appended = await call(
      { mode: "append", path: created.path, blocks: [{ paragraph: "Zwei" }] },
      written
    );

    expect(appended.inventory.map((entry) => entry.preview)).toEqual(["Eins", "Zwei"]);
    expect(existsSync(`${abs}.spec.json`)).toBe(false);
    expect(existsSync(officeSidecarPath(abs))).toBe(true);
    expect(written).toContain(`${abs}.spec.json`);
  });

  it("refuses append/patch on a file edited since, and a create over it says what it replaced", async () => {
    // Session e9ca221d: a re-render from the spec discarded chapters added by a later edit.
    const root = await tmpRoot();
    const call = async (args: Record<string, unknown>) =>
      JSON.parse(
        (await handleDocumentTool(
          "create_document",
          root,
          { path: "documents/arbeit.docx", ...args },
          {}
        ))!
      ) as {
        success: boolean;
        error?: string;
        warning?: string;
      };
    expect((await call({ blocks: [{ type: "paragraph", text: "Eins." }] })).success).toBe(true);
    expect(
      (await call({ mode: "append", blocks: [{ type: "paragraph", text: "Zwei." }] })).success
    ).toBe(true);

    const { appendFile } = await import("node:fs/promises");
    await appendFile(
      path.join(root, "artifacts/documents/arbeit.docx"),
      Buffer.from("edited elsewhere")
    );
    const stale = await call({ mode: "append", blocks: [{ type: "paragraph", text: "Drei." }] });
    expect(stale.success).toBe(false);
    expect(stale.error).toContain("was changed after create_document wrote it");

    const recreated = await call({ blocks: [{ type: "paragraph", text: "Neu." }] });
    expect(recreated.success).toBe(true);
    expect(recreated.warning).toContain(
      "This replaced a version with changes made after it was created"
    );
    expect(
      (await call({ mode: "append", blocks: [{ type: "paragraph", text: "Vier." }] })).success
    ).toBe(true);
  });

  it("counts footnote blocks as delivered, not dropped, and draws the page number once", async () => {
    // Session 490b0220: 92 {type:"footnote"} blocks read as "applied 100 of 192" → "92 dropped".
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Arbeit",
          pageNumber: true,
          header: { text: "Arbeit", pageNumber: true },
          blocks: [
            { type: "paragraph", text: "Satz eins." },
            { type: "footnote", text: "Quelle A." },
            { type: "numbered", bullets: ["Erstens", "Zweitens"] }
          ]
        },
        {}
      ))!
    ) as {
      mutate: { requested: number; applied: number };
      footnotes: number;
      ignored: unknown[];
      message: string;
      warning?: string;
      path: string;
    };
    expect(result.mutate).toMatchObject({ requested: 3, applied: 3 });
    expect(result.footnotes).toBe(1);
    expect(result.ignored).toEqual([]);
    expect(result.message).toContain("1 footnote block(s) became Word footnotes");
    expect(result.warning).toContain("page number shown once, in the footer");
    const { execFileSync } = await import("node:child_process");
    const file = path.join(root, result.path);
    const header = execFileSync("unzip", ["-p", file, "word/header1.xml"], { encoding: "utf8" });
    const footer = execFileSync("unzip", ["-p", file, "word/footer1.xml"], { encoding: "utf8" });
    expect(header).toContain("Arbeit");
    expect(header).not.toContain("PAGE");
    expect(footer).toContain("PAGE");
  });

  it("rejects Excel format/sheets and points at create_spreadsheet", async () => {
    const root = await tmpRoot();
    const byFormat = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        { format: "xlsx", sheets: [{ columns: ["A"], rows: [["1"]] }] },
        {}
      ))!
    ) as { success: boolean; error: string };
    expect(byFormat.success).toBe(false);
    expect(byFormat.error).toContain("create_spreadsheet");
  });

  it("repairs malformed docx block JSON from local models", async () => {
    const root = await tmpRoot();
    const blocks =
      '[{"heading":true,"level":1,"paragraph":"Dinosaurier: Faszinierende Urzeittiere"},{"paragraph":"Dinosaurier lebten über 160 Millionen Jahre lang auf der Erde und entwickelten eine enorme Vielfalt.","bullets":[{"text":"Trias, Jura und Kreide bilden die wichtigsten Erdzeitalter."},{"text":"Einige Arten waren gefiedert und eng mit heutigen Vögeln verwandt."}],"table":{"columns":["Dinosaurier","Besonderheit"],"rows":[["Tyrannosaurus Rex","Kräftiger Biss"],["Triceratops","Drei Hörner"]}, "zebra": true}}]';

    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          format: "docx",
          title: "Dinosaurier Fakten",
          blocks
        },
        {}
      ))!
    ) as { success: boolean; path: string; bytes: number; error?: string };

    expect(result.success).toBe(true);
    expect(result.path).toBe("artifacts/documents/Dinosaurier Fakten.docx");
    expect(result.bytes).toBeGreaterThan(2_000);
  });

  it("writes a sidecar and appends blocks without rewriting the whole spec", async () => {
    const root = await tmpRoot();
    const created = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Brief",
          path: "documents/brief.docx",
          blocks: [{ heading: "One", level: 1 }]
        },
        {}
      ))!
    ) as { success: boolean; path: string };
    expect(created.success).toBe(true);

    const appended = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          mode: "append",
          path: created.path,
          blocks: [{ paragraph: "Two" }]
        },
        {}
      ))!
    ) as {
      success: boolean;
      mode: string;
      _fidelity: { delivered: { blocks: number }; total: { blocks: number } };
    };
    expect(appended.success).toBe(true);
    expect(appended.mode).toBe("append");
    expect(appended._fidelity.delivered.blocks).toBe(1);
    expect(appended._fidelity.total.blocks).toBe(2);
  });

  it("renders tables sent with {key,label} columns and object rows (Heidelberg regression)", async () => {
    // Exact shape a local model produced when asked to replicate a programme
    // table from an image — previously every table was silently dropped and
    // the tool still reported success.
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          format: "docx",
          title: "Programme",
          blocks: [
            { heading: "PROGRAMME AT A GLANCE", level: 1 },
            {
              table: {
                columns: [
                  { key: "date", label: "Date" },
                  { key: "event", label: "Programme Element" },
                  { key: "location", label: "Location" }
                ],
                rows: [
                  { date: "6 July 2026", event: "Online Phase 1 & 2", location: "Online (Zoom)" },
                  { date: "25 - 28 July 2026", event: "Arrival & Module 1", location: "Heidelberg" }
                ],
                theme: { headerFill: "#4A90E2", headerColor: "#FFFFFF", zebraFill: "#F9F9F9" }
              }
            }
          ]
        },
        {}
      ))!
    ) as { success: boolean; path: string; bytes: number; warning?: string; message: string };

    expect(result.success).toBe(true);
    expect(result.warning).toBeUndefined();
    expect(result.message).toContain("1 styled table(s)");

    // The docx must actually contain the table with header labels, cell data,
    // and the themed header fill.
    const { execFileSync } = await import("node:child_process");
    const xml = execFileSync("unzip", ["-p", path.join(root, result.path), "word/document.xml"], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024
    });
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain("Programme Element");
    expect(xml).toContain("Online (Zoom)");
    expect(xml.toUpperCase()).toContain('W:FILL="4A90E2"');
  });

  it("reads a totals row wrapped one array too deep as that row", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          format: "docx",
          title: "Reise",
          blocks: [
            {
              table: {
                columns: ["Posten", "Betrag"],
                rows: [["Hotel", "210 Euro"], [["GESAMT", "640 Euro"]]]
              }
            }
          ]
        },
        {}
      ))!
    ) as { success: boolean; path: string; warning?: string };
    expect(result.success).toBe(true);
    expect(result.warning).toBeUndefined();
    const { execFileSync } = await import("node:child_process");
    const xml = execFileSync("unzip", ["-p", path.join(root, result.path), "word/document.xml"], {
      encoding: "utf8"
    });
    expect(xml).toContain("GESAMT");
    expect(xml).toContain("640 Euro");
  });

  it("matches object-row keys case-insensitively and by column label", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          format: "docx",
          title: "Mixed",
          blocks: [
            {
              table: {
                columns: ["Datum", "Ort"],
                rows: [{ datum: "06.07.", Ort: "Online" }]
              }
            }
          ]
        },
        {}
      ))!
    ) as { success: boolean; warning?: string };
    expect(result.success).toBe(true);
    expect(result.warning).toBeUndefined();
  });

  it("warns instead of silently dropping a table that cannot be parsed", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          format: "docx",
          title: "Broken",
          blocks: [
            { heading: "Ok heading", level: 1 },
            { table: { rows: [["a", "b"]] } } // no columns at all → table dropped
          ]
        },
        {}
      ))!
    ) as { success: boolean; warning?: string; message: string };

    expect(result.success).toBe(true);
    expect(result.warning).toContain("OMITTED");
    expect(result.message).toContain("WARNING");
  });

  it("rejects missing blocks with an actionable error", async () => {
    const root = await tmpRoot();
    const noBlocks = JSON.parse((await handleDocumentTool("create_document", root, {}, {}))!) as {
      success: boolean;
      error: string;
    };
    expect(noBlocks.success).toBe(false);
    expect(noBlocks.error).toContain("blocks");
  });

  it("blocks path escapes out of artifacts/", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          format: "docx",
          path: "../../etc/evil",
          blocks: [{ paragraph: "x" }]
        },
        {}
      ))!
    ) as { success: boolean; error?: string };
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/artifacts/);
  });

  it("promotes heading:true at level 3 and emits a real Word TOC field", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Paper",
          path: "documents/paper.docx",
          blocks: [
            { heading: "Inhaltsverzeichnis", level: 1 },
            { paragraph: "1. Einleitung", numbered: true },
            { paragraph: "2. Analyse", numbered: true },
            { pageBreak: true },
            { heading: "1. Einleitung", level: 1 },
            { heading: "2. Analyse", level: 1 },
            { heading: true, level: 3, paragraph: "2.1 Unterkapitel" },
            { paragraph: "Text." }
          ]
        },
        {}
      ))!
    ) as { success: boolean; path: string };
    expect(result.success).toBe(true);

    const { readFile } = await import("node:fs/promises");
    const sidecar = JSON.parse(
      await readFile(officeSidecarPath(path.join(root, result.path)), "utf8")
    ) as {
      spec: {
        blocks: Array<{ heading?: string; paragraph?: string; toc?: unknown; numbered?: boolean }>;
      };
    };
    expect(sidecar.spec.blocks.some((block) => block.toc)).toBe(true);
    expect(sidecar.spec.blocks.some((block) => block.paragraph === "1. Einleitung")).toBe(false);
    expect(sidecar.spec.blocks.some((block) => block.heading === "2.1 Unterkapitel")).toBe(true);
    expect(sidecar.spec.blocks.some((block) => block.heading === "1. Einleitung")).toBe(true);

    const { execFileSync } = await import("node:child_process");
    const xml = execFileSync("unzip", ["-p", path.join(root, result.path), "word/document.xml"], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024
    });
    expect(xml).toMatch(/TOC/i);
    expect(xml).toMatch(/instrText|w:sdt/i);
    expect(xml).toContain("2.1 Unterkapitel");
    expect(xml).toMatch(/Heading3|heading 3|outlineLvl" w:val="2"/i);
  });

  it("keeps an explicit {toc} block as a Word TOC field", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Paper",
          blocks: [
            { toc: { depth: 3 } },
            { heading: "Einleitung", level: 1 },
            { paragraph: "Hello." }
          ]
        },
        {}
      ))!
    ) as { success: boolean; path: string };
    expect(result.success).toBe(true);
    const { execFileSync } = await import("node:child_process");
    const xml = execFileSync("unzip", ["-p", path.join(root, result.path), "word/document.xml"], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024
    });
    expect(xml).toMatch(/TOC/i);
  });

  it("returns null for other tool names", async () => {
    expect(await handleDocumentTool("create_artifact", "/tmp", {}, {})).toBeNull();
  });

  it("ignores schema-filled figureList/table on a footnote and returns inventory", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Paper",
          path: "documents/paper.docx",
          blocks: [
            { heading: "Einleitung", level: 1 },
            { paragraph: "nimmt das Debütalbum „Preacher's Daughter\"" },
            {
              footnote: "Wikipedia-Artikel „Preacher's Daughter\"",
              figureList: true,
              bibliography: true,
              index: true,
              code: { language: "markdown", text: "" },
              table: {
                columns: ["Spalte 1", "Spalte 2"],
                rows: [["Zelle 1", "Zelle 2"]],
                zebra: true,
                theme: { headerFill: "#f0f0f0" }
              }
            }
          ]
        },
        {}
      ))!
    ) as {
      success: boolean;
      path: string;
      ignored: Array<{ keys: string[] }>;
      inventory: Array<{ index: number; type: string; preview: string }>;
      mutate: { applied: number; total: number };
    };
    expect(result.success).toBe(true);
    expect(result.inventory).toHaveLength(2);
    expect(result.inventory.map((entry) => entry.type)).toEqual(["heading", "paragraph"]);
    expect(result.ignored[0]?.keys).toEqual(
      expect.arrayContaining(["figureList", "bibliography", "index", "table", "code"])
    );
    expect(result.mutate.total).toBe(2);

    const { execFileSync } = await import("node:child_process");
    const xml = execFileSync("unzip", ["-p", path.join(root, result.path), "word/document.xml"], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024
    });
    expect(xml).not.toContain("List of Figures");
    expect(xml).not.toContain("Spalte 1");
  });

  it("patch renames a heading and keeps its level; another block type replaces", async () => {
    const root = await tmpRoot();
    const call = async (args: Record<string, unknown>) =>
      JSON.parse((await handleDocumentTool("create_document", root, args, {}))!) as {
        success: boolean;
        path: string;
      };
    const created = await call({
      title: "Bericht",
      path: "documents/bericht.docx",
      blocks: [{ heading: "Ergebnisse", level: 2 }, { paragraph: "Alt" }]
    });
    await call({
      mode: "patch",
      path: created.path,
      patch: [
        { index: 0, block: { heading: "Ergebnisse Q3" } },
        { index: 1, block: { bullets: ["a", "b"] } }
      ]
    });
    const { readFile } = await import("node:fs/promises");
    const sidecar = JSON.parse(
      await readFile(officeSidecarPath(path.join(root, created.path)), "utf8")
    ) as {
      spec: { blocks: Array<Record<string, unknown>> };
    };
    expect(sidecar.spec.blocks[0]).toMatchObject({ heading: "Ergebnisse Q3", level: 2 });
    expect(sidecar.spec.blocks[1]).toEqual({ bullets: ["a", "b"] });
  });

  it("patches by index insert without clobbering citationStyle", async () => {
    const root = await tmpRoot();
    const created = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Paper",
          path: "documents/paper.docx",
          citationStyle: "chicago",
          blocks: [{ heading: "One", level: 1 }, { paragraph: "Alpha" }, { paragraph: "Gamma" }]
        },
        {}
      ))!
    ) as { success: boolean; path: string };

    const patched = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          mode: "patch",
          path: created.path,
          patch: [{ index: 1, insert: "after", block: { paragraph: "Beta" } }]
        },
        {}
      ))!
    ) as { success: boolean; inventory: Array<{ preview: string }> };

    expect(patched.success).toBe(true);
    expect(patched.inventory.map((entry) => entry.preview)).toEqual([
      "One",
      "Alpha",
      "Beta",
      "Gamma"
    ]);

    const { readFile } = await import("node:fs/promises");
    const sidecar = JSON.parse(
      await readFile(officeSidecarPath(path.join(root, created.path)), "utf8")
    ) as {
      spec: { citationStyle?: string };
    };
    expect(sidecar.spec.citationStyle).toBe("chicago");
  });

  it("warns when append adds a second toc", async () => {
    const root = await tmpRoot();
    const created = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          path: "documents/paper.docx",
          blocks: [{ toc: { depth: 3 } }, { heading: "A", level: 1 }]
        },
        {}
      ))!
    ) as { path: string };

    const appended = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          mode: "append",
          path: created.path,
          blocks: [{ toc: { depth: 2 } }, { heading: "B", level: 1 }]
        },
        {}
      ))!
    ) as { warning?: string; mutate: { total: number } };
    expect(appended.warning).toMatch(/already has a TOC/i);
    expect(appended.mutate.total).toBe(4);
  });

  it("reports typed note markers with the patch that makes them Word footnotes — status stays ok", async () => {
    // Live eval docx-hausarbeit-research 2026-10-06: 22 "[n]" markers, 0 footnote fields, a typed source list.
    const root = await tmpRoot();
    const call = async (args: Record<string, unknown>) =>
      JSON.parse(
        (await handleDocumentTool(
          "create_document",
          root,
          { path: "documents/arbeit.docx", ...args },
          {}
        ))!
      ) as {
        success: boolean;
        status: string;
        footnotes: number;
        warning?: string;
        message: string;
      };
    const created = await call({
      blocks: [
        { type: "heading", text: "Einleitung", level: 1 },
        {
          type: "paragraph",
          text: "Das Album erschien 2022.[1] Pitchfork sprach von »smoldering Americana«.[2]"
        },
        { type: "paragraph", text: "Die Figur stirbt am Ende.¹" },
        { type: "heading", text: "Quellen", level: 1 },
        { type: "paragraph", text: "[1] Wikipedia, Preacher's Daughter." },
        { type: "paragraph", text: "[2] Rytlewski, Pitchfork, 2022." }
      ]
    });
    expect(created).toMatchObject({ success: true, status: "ok", footnotes: 0 });
    expect(created.warning).toContain(
      'Typed note markers: 3 like "[1]" / "¹" in 2 paragraph(s) without a Word footnote (inventory 1, 2)'
    );
    expect(created.warning).toContain("the document has no Word footnotes");
    expect(created.warning).toContain("2 paragraph(s) (inventory 4, 5) start with a marker");
    expect(created.warning).toContain(
      'create_document mode "patch", patch:[{index:1, block:{type:"paragraph"'
    );
    expect(created.message).toContain("WARNING: Typed note markers");

    // The fix the note names works: the note text becomes a Word footnote and the note goes away.
    const patched = await call({
      mode: "patch",
      patch: [
        {
          index: 1,
          block: {
            type: "paragraph",
            text: "Das Album erschien 2022. Pitchfork sprach von »smoldering Americana«.",
            footnotes: ["Wikipedia, Preacher's Daughter.", "Rytlewski, Pitchfork, 2022."]
          }
        },
        {
          index: 2,
          block: {
            type: "paragraph",
            text: "Die Figur stirbt am Ende.",
            footnote: "Maicki, The FADER, 2022."
          }
        },
        { index: 4, delete: true },
        { index: 5, delete: true }
      ]
    });
    expect(patched).toMatchObject({ success: true, footnotes: 3 });
    expect(patched.warning ?? "").not.toContain("Typed note markers");
  });

  it("says nothing about notes when every marked paragraph carries its own Word footnote", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Belegt",
          blocks: [
            { type: "paragraph", text: "Das Album erschien 2022.", footnote: "Wikipedia." },
            {
              type: "paragraph",
              runs: [
                { text: "Erschienen 2022", footnote: "Pitchfork." },
                { text: " in 120 m² Studio [2024]." }
              ]
            }
          ]
        },
        {}
      ))!
    ) as { footnotes: number; warning?: string };
    expect(result.footnotes).toBe(2);
    expect(result.warning ?? "").not.toContain("Typed note markers");
  });
});
