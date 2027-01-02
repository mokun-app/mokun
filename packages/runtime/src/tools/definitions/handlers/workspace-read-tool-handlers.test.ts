import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleWorkspaceReadTool,
  isExtractableDocumentPath
} from "./workspace-read-tool-handlers.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { buildMinimalPdf } from "../../document/fixtures/minimal-pdf.js";
import { jpegWithExif } from "../../document/fixtures/minimal-jpeg.js";
import { parseToolVisionMarker } from "../../tool-result-vision.js";
import { isToolError } from "../../../agent/turn/tool-call/tool-result-report.js";
import {
  runWithHandlerRefusalProbe,
  type HandlerRefusalProbe
} from "../../../utils/tool-call-context.js";
import {
  HASHLINE_FOOTER_DISCLOSURE,
  HASHLINE_READ_DISCLOSURE
} from "../../../utils/line-hashing.js";

describe("handleWorkspaceReadTool deliverable scoping", () => {
  let ws = "";

  afterEach(() => {
    if (ws) fs.rmSync(ws, { recursive: true, force: true });
    ws = "";
  });

  it("lists skill_output of a chat session root without naming the chats/ layout", async () => {
    ws = makeTempDirSync("mokun-ws-ls-");
    const sessionId = "sess-abc";
    const sessionRoot = path.join(ws, "chats", sessionId);
    fs.mkdirSync(path.join(sessionRoot, "skill_output", "tmp"), { recursive: true });
    fs.writeFileSync(
      path.join(sessionRoot, "skill_output", "tmp", "starter-deck.html"),
      "<html></html>"
    );

    const out = await handleWorkspaceReadTool(
      "workspace_ls",
      { path: "skill_output" },
      { workspaceRoot: sessionRoot }
    );

    expect(out).toContain("skill_output");
    expect(out).toContain("tmp");
    expect(out).not.toContain(`chats/${sessionId}`);
  });

  it("reads index.html when path is . and paths names the file", async () => {
    ws = makeTempDirSync("mokun-ws-path-dot-");
    fs.writeFileSync(path.join(ws, "index.html"), "<html><body>hello</body></html>");

    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: ".", paths: ["index.html"] },
      { workspaceRoot: ws }
    );

    expect(out).toContain("hello");
    expect(out).not.toMatch(/Listed \./);
    expect(out).not.toContain("(0 entries)");
  });

  it("honors limit when anchor_line is set without mode (slice seek)", async () => {
    ws = makeTempDirSync("mokun-ws-seek-");
    const lines = Array.from({ length: 200 }, (_, i) => {
      if (i === 99) return "function target() {";
      if (i === 100) return "  return 1;";
      if (i === 101) return "}";
      return `// line ${i + 1}`;
    });
    fs.writeFileSync(path.join(ws, "big.js"), lines.join("\n"));

    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "big.js", anchor_line: 100, limit: 20 },
      { workspaceRoot: ws }
    );

    expect(out).toBeTruthy();
    expect(out!).toMatch(/lines 100-\d+/);
    expect(out!).toContain("function target()");
    // Must not expand to the entire file via indentation.
    expect(out!).not.toMatch(/lines 1-\d+ of 200/);
    const numbered = [...out!.matchAll(/^\d+:/gm)];
    expect(numbered.length).toBeLessThanOrEqual(25);
  });

  it("reads a JS function symbol without a tree-sitter query crash", async () => {
    ws = makeTempDirSync("mokun-ws-sym-");
    fs.writeFileSync(
      path.join(ws, "main.js"),
      "function draw(){ ctx.ellipse(0,0,1,1,0,0,Math.PI*2); }\n"
    );
    const out = await handleWorkspaceReadTool(
      "workspace_read_symbol",
      { path: "main.js", symbol: "draw", type: "function" },
      { workspaceRoot: ws }
    );
    expect(out).toContain("function draw()");
    expect(out).not.toMatch(/Bad pattern structure/i);
    expect(out).not.toMatch(/^Error:/);
  });

  it("routes workspace_read view=skeleton to the existing skeleton reader", async () => {
    ws = makeTempDirSync("mokun-ws-view-skeleton-");
    fs.writeFileSync(path.join(ws, "main.js"), "function draw(){ return 1; }\n");
    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "main.js", view: "skeleton" },
      { workspaceRoot: ws }
    );
    expect(out).toContain("(skeleton)");
    expect(out).toContain("draw");
    expect(out).not.toContain("return 1;\n");
  });

  it("routes workspace_read view=excerpt and view=reduce to workspaceReduce", async () => {
    ws = makeTempDirSync("mokun-ws-view-reduce-");
    fs.writeFileSync(
      path.join(ws, "large.js"),
      Array.from({ length: 80 }, (_, i) => `const line${i} = ${i};`).join("\n")
    );
    const excerpt = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "large.js", view: "excerpt", max_chars: 500 },
      { workspaceRoot: ws }
    );
    const reduced = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "large.js", view: "reduce", max_chars: 500 },
      { workspaceRoot: ws }
    );
    expect(excerpt).toBeTruthy();
    expect(reduced).toBeTruthy();
    expect(excerpt!.length).toBeLessThan(2_000);
    expect(reduced!.length).toBeLessThan(2_000);
  });

  it("lists ZIP inventory and reads only an explicitly selected safe text entry", async () => {
    ws = makeTempDirSync("mokun-ws-zip-");
    fs.writeFileSync(path.join(ws, "notes.txt"), "hello from archive\n");
    fs.writeFileSync(path.join(ws, "install.exe"), "not executable, but active by name\n");
    execFileSync("zip", ["-q", "bundle.zip", "notes.txt", "install.exe"], { cwd: ws });

    const inventory = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "bundle.zip" },
      { workspaceRoot: ws }
    );
    expect(JSON.parse(inventory!)).toMatchObject({
      success: true,
      kind: "zip_archive_inventory",
      entries: expect.arrayContaining([
        expect.objectContaining({ name: "notes.txt", readableText: true }),
        expect.objectContaining({ name: "install.exe", blockedReason: "active_content" })
      ])
    });

    const note = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "bundle.zip", archive_entry: "notes.txt" },
      { workspaceRoot: ws }
    );
    expect(note).toContain("hello from archive");

    const blocked = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "bundle.zip", archive_entry: "install.exe" },
      { workspaceRoot: ws }
    );
    expect(blocked).toContain("active_content");
    expect(blocked).not.toContain("not executable");
  });

  it("lists a file path as that one file and says how to read it", async () => {
    ws = makeTempDirSync("mokun-ws-ls-file-");
    fs.mkdirSync(path.join(ws, "decks"), { recursive: true });
    fs.writeFileSync(path.join(ws, "decks", "plan.pptx"), Buffer.from([0x50, 0x4b, 3, 4, 0, 0]));
    const out = JSON.parse(
      (await handleWorkspaceReadTool(
        "workspace_ls",
        { path: "decks/plan.pptx" },
        { workspaceRoot: ws }
      ))!
    ) as { ok: boolean; result: { entries: Array<{ name: string; type: string }>; note?: string } };
    expect(out.ok).toBe(true);
    expect(out.result.entries).toMatchObject([{ name: "plan.pptx", type: "file" }]);
    expect(out.result.note).toContain('workspace_read path="decks/plan.pptx"');
  });

  it("answers view=skeleton on a deck with its slide outline, not a code skeleton", async () => {
    ws = makeTempDirSync("mokun-ws-deck-skeleton-");
    const { handlePresentationTool } = await import("./presentation-tool-handlers.js");
    const created = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        {
          title: "Strategie 2027",
          path: "presentations/strategie.pptx",
          slides: [
            { layout: "title", title: "Strategie 2027" },
            { layout: "bullets", title: "Markt", bullets: [{ text: "Wachstum 8 %" }] },
            { layout: "bullets", title: "Anhang", bullets: [{ text: "Quellen" }] }
          ]
        },
        { workspaceRoot: ws }
      ))!
    ) as { path: string };
    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: created.path, view: "skeleton" },
      { workspaceRoot: ws }
    );
    expect(out).not.toContain("no definitions found");
    expect(out).toContain("(outline)");
    expect(out).toMatch(/slide 3: Anhang .*\[#slide=3\]/);
    expect(out).toContain(`ref="${created.path}#slide=1"`);
  });

  it("unscopes glob hits under chats/<session>/artifacts/", async () => {
    ws = makeTempDirSync("mokun-ws-glob-");
    const sessionId = "sess-abc";
    const sessionRoot = path.join(ws, "chats", sessionId);
    const file = path.join(sessionRoot, "artifacts", "dinosaurs", "t-rex.png");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "png");

    const out = await handleWorkspaceReadTool(
      "workspace_glob",
      { pattern: "**/*.png" },
      { workspaceRoot: sessionRoot }
    );

    expect(out).toContain("artifacts/dinosaurs/t-rex.png");
    expect(out).not.toContain(`chats/${sessionId}`);

    // `workspace_ls pattern=…` is the wire frontdoor for the same glob.
    const viaLs = await handleWorkspaceReadTool(
      "workspace_ls",
      { pattern: "**/*.png" },
      { workspaceRoot: sessionRoot }
    );
    expect(viaLs).toBe(out);
  });

  it("says how many files git ignores a glob left out", async () => {
    ws = makeTempDirSync("mokun-ws-ignored-");
    execFileSync("git", ["init", "-q"], { cwd: ws });
    fs.writeFileSync(path.join(ws, ".gitignore"), "out/\n");
    fs.mkdirSync(path.join(ws, "out"));
    fs.writeFileSync(path.join(ws, "out", "app.js"), "x");
    fs.writeFileSync(path.join(ws, "app.ts"), "x");
    const glob = (args: Record<string, unknown>) =>
      handleWorkspaceReadTool("workspace_glob", args, { workspaceRoot: ws });
    const note =
      "1 file ignored by git left out — give their folder as path, or their name as pattern, to list them";
    expect(await glob({ pattern: "**/*" })).toBe(`.gitignore\napp.ts\n[${note}]`);
    expect(await glob({ pattern: "**/*", details: true })).toContain(note);
    expect(await glob({ pattern: "**/*", path: "out" })).toBe("out/app.js");
  });

  it("honors include_anchors:false on hashline and does not inject Word§", async () => {
    ws = makeTempDirSync("mokun-ws-anchors-");
    fs.mkdirSync(path.join(ws, "css"), { recursive: true });
    fs.writeFileSync(path.join(ws, "css", "style.css"), "body { color: red; }\n");

    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "css/style.css", include_anchors: "False" },
      { workspaceRoot: ws, preferredEditFormat: "hashline" }
    );

    expect(out).toContain("body { color: red; }");
    expect(out).not.toContain("§");
    expect(out).not.toContain("[hash-line]");
  });

  it("defaults Word§ anchors on hashline and discloses they are not on disk", async () => {
    ws = makeTempDirSync("mokun-ws-hashline-");
    fs.writeFileSync(path.join(ws, "app.css"), "html { margin: 0; }\n");

    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "app.css" },
      { workspaceRoot: ws, preferredEditFormat: "hashline" }
    );

    expect(out).toMatch(/^\d+:\s+[A-Za-z]+§/m);
    expect(out).toContain("[hash-line]");
    expect(out).toContain("not file bytes");
    // Footer repeats the disclosure so a long read that scrolled the header still discloses it.
    expect(out).toContain("§ markers above are edit chrome, not file bytes");
  });

  it("discloses Word§ anchors on a skeleton read when include_anchors is true", async () => {
    ws = makeTempDirSync("mokun-ws-skel-anchors-");
    fs.writeFileSync(path.join(ws, "main.js"), "function draw(){ return 1; }\n");

    const out = await handleWorkspaceReadTool(
      "workspace_read_skeleton",
      { paths: ["main.js"], include_anchors: true },
      { workspaceRoot: ws }
    );

    expect(out).toContain("(skeleton)");
    expect(out).toContain("[hash-line]");
    expect(out).toContain("not file bytes");
  });

  it("discloses Word§ anchors on a symbol read when include_anchors is true", async () => {
    ws = makeTempDirSync("mokun-ws-sym-anchors-");
    fs.writeFileSync(
      path.join(ws, "main.js"),
      "function draw(){ ctx.ellipse(0,0,1,1,0,0,Math.PI*2); }\n"
    );

    const out = await handleWorkspaceReadTool(
      "workspace_read_symbol",
      { path: "main.js", symbol: "draw", type: "function", include_anchors: true },
      { workspaceRoot: ws }
    );

    expect(out).toContain("function draw()");
    expect(out).toContain("[hash-line]");
    expect(out).toContain("not file bytes");
  });

  it("discloses once around a multi-path anchored skeleton read", async () => {
    ws = makeTempDirSync("mokun-ws-skel-multi-");
    fs.writeFileSync(path.join(ws, "a.js"), "function alpha(){ return 1; }\n");
    fs.writeFileSync(path.join(ws, "b.js"), "function beta(){ return 2; }\n");

    const out = (await handleWorkspaceReadTool(
      "workspace_read_skeleton",
      { paths: ["a.js", "b.js"], include_anchors: true },
      { workspaceRoot: ws }
    ))!;

    expect(out).toContain("a.js (skeleton)");
    expect(out).toContain("b.js (skeleton)");
    expect(out.split(HASHLINE_READ_DISCLOSURE)).toHaveLength(2);
    expect(out.split(HASHLINE_FOOTER_DISCLOSURE)).toHaveLength(2);
    expect(out.startsWith(HASHLINE_READ_DISCLOSURE)).toBe(true);
    expect(out.endsWith(HASHLINE_FOOTER_DISCLOSURE)).toBe(true);
  });

  it("never calls a literal § in the file edit chrome when anchors are off", async () => {
    ws = makeTempDirSync("mokun-ws-literal-section-");
    fs.writeFileSync(
      path.join(ws, "legal.js"),
      'function clause(){ return "see § 5 of the contract"; }\n'
    );

    const skeleton = await handleWorkspaceReadTool(
      "workspace_read_skeleton",
      { paths: ["legal.js"] },
      { workspaceRoot: ws }
    );
    const symbol = await handleWorkspaceReadTool(
      "workspace_read_symbol",
      { path: "legal.js", symbol: "clause", type: "function" },
      { workspaceRoot: ws }
    );

    expect(symbol).toContain("§ 5 of the contract");
    for (const out of [skeleton, symbol]) {
      expect(out).not.toContain("[hash-line]");
    }
  });
});

describe("handleWorkspaceReadTool spreadsheets", () => {
  it("shows a small workbook with its sheet ref and addressed cells (column letters + row numbers)", async () => {
    const ws = makeTempDirSync("mokun-ws-xlsx-");
    const ExcelJS = (await import("@excel.js/exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Umsatz");
    for (const row of [
      ["Monat", "Umsatz"],
      ["Jan", 1200],
      ["Feb", 1500],
      ["Mär", 1800]
    ])
      sheet.addRow(row);
    await workbook.xlsx.writeFile(path.join(ws, "umsatz.xlsx"));

    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "umsatz.xlsx" },
      { workspaceRoot: ws }
    );

    // An editor of cells reads `Umsatz!B3` off this grid: sheet ref in the
    // heading, column letters in the header, source row numbers per row.
    expect(out).toContain("[Sheet 1: Umsatz · #Umsatz!A1:B4]");
    expect(out).toContain("| Row | A | B |");
    expect(out).toContain("| 1 | Monat | Umsatz |");
    expect(out).toContain("| 3 | Feb | 1500 |");
  });
});

describe("isExtractableDocumentPath", () => {
  it("detects supported binary document/image formats", () => {
    expect(isExtractableDocumentPath("uploads/report.pdf")).toBe(true);
    expect(isExtractableDocumentPath("docs/pitch.pptx")).toBe(true);
    expect(isExtractableDocumentPath("docs/plan.docx")).toBe(true);
    expect(isExtractableDocumentPath("images/contact-sheet.png")).toBe(true);
    expect(isExtractableDocumentPath("uploads/bundle.zip")).toBe(true);
    expect(isExtractableDocumentPath("uploads/diagram.svg")).toBe(true);
    expect(isExtractableDocumentPath("notes/readme.md")).toBe(false);
  });
});

describe("handleWorkspaceReadTool e-mail through the document plane", () => {
  // Live eval cowork_hard 2026-10-06: `.msg` came back "Cannot read binary file", `.eml` as raw MIME.
  it("reads an Outlook .msg and an .eml with its CSV attachment as parsed mail", async () => {
    const { buildMinimalMsg } = await import("../../document/fixtures/minimal-msg.js");
    const dir = makeTempDirSync("mokun-ws-mail-");
    fs.writeFileSync(
      path.join(dir, "Rückmeldung.msg"),
      buildMinimalMsg({
        subject: "Re: Anfrage",
        body: "Listenpreis 3.000 EUR, 15 % Rabatt.",
        senderName: "Datenhafen AG",
        senderEmail: "a@example.de"
      })
    );
    const eml = [
      "From: CloudNord <v@example.de>",
      "Subject: Angebot",
      'Content-Type: multipart/mixed; boundary="b"',
      "",
      "--b",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Positionen im Anhang.",
      "--b",
      'Content-Type: text/csv; name="Positionen.csv"',
      'Content-Disposition: attachment; filename="Positionen.csv"',
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from("Position;Betrag\nServerwartung;1.800,00\n").toString("base64"),
      "--b--",
      ""
    ].join("\r\n");
    fs.writeFileSync(path.join(dir, "Angebot.eml"), eml);
    const msg = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "Rückmeldung.msg" },
      { workspaceRoot: dir }
    );
    expect(msg).not.toContain("Cannot read binary file");
    expect(msg).toContain("15 % Rabatt");
    const mail = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "Angebot.eml" },
      { workspaceRoot: dir }
    );
    expect(mail).toContain("Attachment: Positionen.csv");
    expect(mail).toMatch(/Serverwartung[\s|]+1[.,]?800/);
    expect(mail).not.toContain("Content-Transfer-Encoding: base64");
  });
});

describe("handleWorkspaceReadTool legacy text encodings", () => {
  // Live eval cowork_hard 2026-10-06: a windows-1252 bank export read as "Empf�nger".
  it("decodes a windows-1252 CSV and says so; UTF-8 stays as it is", async () => {
    const dir = makeTempDirSync("mokun-ws-cp1252-");
    const text = "Buchungs-ID;Empfänger;Betrag\nB-1;Bürobedarf AG;89,90\n";
    fs.writeFileSync(
      path.join(dir, "zahlungen.csv"),
      Buffer.from([...text].map((ch) => ch.charCodeAt(0)))
    );
    fs.writeFileSync(path.join(dir, "utf8.csv"), text, "utf8");
    const legacy = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "zahlungen.csv" },
      { workspaceRoot: dir }
    );
    expect(legacy).toContain("Empfänger");
    expect(legacy).toContain("Bürobedarf AG");
    expect(legacy).not.toContain("�");
    expect(legacy).toContain("Decoded as windows-1252");
    const utf8 = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "utf8.csv" },
      { workspaceRoot: dir }
    );
    expect(utf8).toContain("Bürobedarf AG");
    expect(utf8).not.toContain("Decoded as");
  });
});

describe("handleWorkspaceReadTool excerpt view of a document", () => {
  let ws = "";
  afterEach(() => {
    if (ws) fs.rmSync(ws, { recursive: true, force: true });
    ws = "";
  });

  it("reads a PDF through the document plane instead of refusing it as binary", async () => {
    ws = makeTempDirSync("mokun-ws-excerpt-pdf-");
    fs.writeFileSync(
      path.join(ws, "Lease.pdf"),
      buildMinimalPdf([{ texts: [{ x: 72, y: 750, size: 12, text: "Monthly rent: 1.850 EUR" }] }])
    );
    fs.writeFileSync(path.join(ws, "notes.txt"), "first line\nsecond line\n");

    const pdf = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "Lease.pdf", view: "excerpt", max_chars: 3000 },
      { workspaceRoot: ws }
    );
    expect(pdf).toContain("1.850 EUR");
    expect(pdf).not.toContain("Cannot read binary file");

    const both = await handleWorkspaceReadTool(
      "workspace_read",
      { paths: ["Lease.pdf", "notes.txt"], view: "excerpt" },
      { workspaceRoot: ws }
    );
    expect(both).toContain("=== Lease.pdf ===");
    expect(both).toContain("1.850 EUR");
    expect(both).toContain("second line");

    const reduced = await handleWorkspaceReadTool(
      "workspace_reduce",
      { path: "Lease.pdf", mode: "excerpt" },
      { workspaceRoot: ws }
    );
    expect(reduced).toContain("1.850 EUR");
  });
});

describe("workspace_read result outcome", () => {
  let ws = "";

  afterEach(() => {
    if (ws) fs.rmSync(ws, { recursive: true, force: true });
    ws = "";
  });

  it("judges a read by the handler's failure, never by the file's text", async () => {
    ws = makeTempDirSync("mokun-ws-read-outcome-");
    const bodies: Record<string, string> = {
      "locale.json": JSON.stringify({ error: "Etwas ist schiefgelaufen" }, null, 2),
      "fixture.json": JSON.stringify({ ok: false }),
      "flags.json": JSON.stringify({ success: false }),
      "app.log": "error: disk quota exceeded\nretrying\n"
    };
    for (const [name, text] of Object.entries(bodies)) {
      fs.writeFileSync(path.join(ws, name), text);
      const out = await handleWorkspaceReadTool(
        "workspace_read",
        { path: name },
        { workspaceRoot: ws }
      );
      expect(isToolError(out ?? "", "workspace_read"), name).toBe(false);
    }

    const missing = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "nope.json" },
      { workspaceRoot: ws }
    );
    expect(isToolError(missing ?? "", "workspace_read")).toBe(true);
    const noTarget = await handleWorkspaceReadTool("workspace_read", {}, { workspaceRoot: ws });
    expect(isToolError(noTarget ?? "", "workspace_read")).toBe(true);
  });
});

describe("handleWorkspaceReadTool image reads and the turn's image input", () => {
  let ws = "";

  afterEach(() => {
    if (ws) fs.rmSync(ws, { recursive: true, force: true });
    ws = "";
  });

  function attachSpy() {
    return vi.fn(async (sessionId: string, sourcePath: string) => ({
      id: "img-1",
      sessionId,
      originalPath: sourcePath,
      tempPath: sourcePath,
      mimeType: "image/jpeg" as const,
      extension: ".jpg" as const,
      sizeBytes: 3,
      width: 300,
      height: 150,
      createdAt: 0
    }));
  }

  function photoWorkspace(): string {
    ws = makeTempDirSync("mokun-ws-photo-");
    fs.mkdirSync(path.join(ws, "uploads"));
    fs.writeFileSync(path.join(ws, "uploads", "beach.jpg"), jpegWithExif("2025:07:14 18:22:05"));
    return ws;
  }

  it("attaches pixels when the turn takes images", async () => {
    const attachImageFromPath = attachSpy();
    const out = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "uploads/beach.jpg" },
      { workspaceRoot: photoWorkspace(), sessionId: "s1", attachImageFromPath }
    );

    expect(attachImageFromPath).toHaveBeenCalledOnce();
    expect(parseToolVisionMarker(out ?? "").refs).toHaveLength(1);
  });

  it("never claims pixels a text-only turn will not receive, and gives the file's text instead", async () => {
    const attachImageFromPath = attachSpy();
    const out =
      (await handleWorkspaceReadTool(
        "workspace_read",
        { path: "uploads/beach.jpg" },
        {
          workspaceRoot: photoWorkspace(),
          sessionId: "s1",
          attachImageFromPath,
          visionAvailable: false
        }
      )) ?? "";

    expect(attachImageFromPath).not.toHaveBeenCalled();
    expect(parseToolVisionMarker(out).refs).toHaveLength(0);
    expect(out).toMatch(/^\[Image not visible: uploads\/beach\.jpg\]/);
    expect(out).not.toContain("embedded");
    expect(out).toContain("300×150");
  }, 60_000);
});

describe("workspace_read opened files", () => {
  let ws = "";

  afterEach(() => {
    if (ws) fs.rmSync(ws, { recursive: true, force: true });
    ws = "";
  });

  const opened = async (args: Record<string, unknown>, name = "workspace_read") => {
    const probe: HandlerRefusalProbe = { refused: false };
    await runWithHandlerRefusalProbe(probe, () =>
      handleWorkspaceReadTool(name, args, { workspaceRoot: ws })
    );
    return probe.openedFiles;
  };

  it.each([
    ["full", {}],
    ["excerpt", { view: "excerpt" }],
    ["reduce", { view: "reduce" }],
    ["skeleton", { view: "skeleton" }]
  ])("names only the files whose section delivered content (%s view)", async (_view, extra) => {
    ws = makeTempDirSync("mokun-ws-opened-");
    fs.writeFileSync(path.join(ws, "a.js"), "function alpha(){ return 1; }\n");
    fs.writeFileSync(path.join(ws, "b.js"), "function beta(){ return 2; }\n");
    expect(await opened({ paths: ["a.js", "missing.js", "b.js"], ...extra })).toEqual([
      "a.js",
      "b.js"
    ]);
  });

  it("says nothing for a single file", async () => {
    ws = makeTempDirSync("mokun-ws-opened-single-");
    fs.writeFileSync(path.join(ws, "a.js"), "let a = 1;\n");
    expect(await opened({ path: "a.js" })).toBeUndefined();
  });
});
