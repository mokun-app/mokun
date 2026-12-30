/**
 * Text-only inputs in run_analysis: every input's extracted text is reachable
 * as `texts[name]` in ONE sandbox (both engines), a folder ref fans out to the
 * files inside it, and frame-shaped code over table-less inputs gets told
 * where the text is. Live incident: 80 invoice PDFs, `dfs` empty, 6 turns.
 */

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { sessionScratchRel } from "../../sessions/session-scratch.js";
import { ANALYSIS_TOOLS } from "../definitions/analysis-tools.js";
import { MAX_ANALYSIS_INPUT_FILES } from "./analysis-inputs.js";
import { handleAnalysisTool } from "../definitions/handlers/analysis-tool-handlers.js";
import { buildMinimalPdf } from "../document/fixtures/minimal-pdf.js";
import {
  joinAnalysisTexts,
  loadAnalysisInputs,
  missingInputsError,
  textOnlyInputsHint,
  type AnalysisDataPayload
} from "./run-analysis-load.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const stagedResources = path.resolve(here, "../../../../swift-gui/Mokun/Resources");
const hasStagedPython = existsSync(path.join(stagedResources, "python", "bin", "python3"));

/** More invoices than one explicit `inputs` list may name (32). */
const INVOICES = 40;
const amountOf = (i: number) => 250 + 37 * i;
const TOTAL = Array.from({ length: INVOICES }, (_, i) => amountOf(i)).reduce((a, b) => a + b, 0);

let root: string;

beforeAll(async () => {
  root = await makeTempDir("mokun-analysis-texts-");
  const dir = path.join(root, "Rechnungen");
  await mkdir(path.join(dir, "Archiv"), { recursive: true });
  for (let i = 0; i < INVOICES; i++) {
    const nr = String(i + 1).padStart(3, "0");
    const amount = amountOf(i).toLocaleString("de-DE", { minimumFractionDigits: 2 });
    const lines = [`Rechnungsnummer: R-2025-${nr}`, `Gesamtbetrag: ${amount} EUR`];
    await writeFile(
      path.join(dir, `Rechnung-${nr}.pdf`),
      buildMinimalPdf([
        { texts: lines.map((text, row) => ({ x: 72, y: 750 - row * 15, size: 10, text })) }
      ])
    );
  }
  // Not loaded: hidden files, unknown binaries and nested folders.
  await writeFile(path.join(dir, ".DS_Store"), Buffer.from([0, 1, 2, 3]));
  await writeFile(path.join(dir, "scan.bin"), Buffer.from([0, 1, 2, 3]));
  await writeFile(path.join(dir, "Archiv", "Rechnung-999.txt"), "Gesamtbetrag: 1.000.000,00 EUR");
  await mkdir(path.join(root, "Leer"));
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
});

async function run(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const output = await handleAnalysisTool("run_analysis", args, {
    workspaceRoot: root,
    sessionId: "harbor-7"
  });
  return JSON.parse(output!) as Record<string, unknown>;
}

const useJs = () => vi.stubEnv("MOKUN_ANALYSIS_PYTHON", path.join(root, "no-python"));
const usePython = () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "");
  vi.stubEnv("MOKUN_RESOURCES", stagedResources);
};

describe("texts in the loading plane", () => {
  it("joins texts the way both engines derive file_text", () => {
    expect(joinAnalysisTexts({})).toBeNull();
    expect(joinAnalysisTexts({ a: "only" })).toBe("only");
    expect(joinAnalysisTexts({ a: "x", b: "y" })).toBe("## a\nx\n\n## b\ny");
  });

  it("hints at texts only for frame-shaped code over table-less inputs", () => {
    const textOnly: AnalysisDataPayload = { rows: null, columns: null, texts: { a: "x", b: "y" } };
    expect(textOnlyInputsHint(textOnly, "for k, v in dfs.items(): pass")).toMatch(
      /texts \(input name → text; keys "a", "b"\)/
    );
    expect(textOnlyInputsHint(textOnly, "result = len(texts)")).toBeNull();
    const withTable: AnalysisDataPayload = {
      ...textOnly,
      tables: [{ name: "t", file: "t.pdf", columns: ["a"], rows: [[1]], refs: [] }]
    };
    expect(textOnlyInputsHint(withTable, "dfs['t']")).toBeNull();
  });

  it("keys every input's text by its input name, with no frames for text-only PDFs", async () => {
    const files = ["Rechnung-001.pdf", "Rechnung-002.pdf"].map((name) => ({
      absPath: path.join(root, "Rechnungen", name),
      file: `Rechnungen/${name}`
    }));
    const loaded = await loadAnalysisInputs(files);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.payload.tables).toBeUndefined();
    expect(Object.keys(loaded.payload.texts)).toEqual(["Rechnung-001", "Rechnung-002"]);
    expect(loaded.payload.texts["Rechnung-002"]).toContain("Gesamtbetrag: 287,00 EUR");
  });
});

describe("calls that loaded no input", () => {
  it("flags code over preloaded content, not self-defined names or plain compute", () => {
    expect(missingInputsError("for name, text in texts.items(): pass")).toMatch(
      /texts is empty — nothing is loaded in this sandbox yet/
    );
    expect(missingInputsError("result = len(dfs) + len(file_text)")).toMatch(
      /dfs\/file_text are empty/
    );
    expect(missingInputsError("df = pd.DataFrame({'a': [1]})\nresult = df.a.sum()")).toBeNull();
    expect(missingInputsError("const texts = ['a']; return texts.length;")).toBeNull();
    expect(missingInputsError("result = 2 + 2")).toBeNull();
  });

  it("fails before the spawn instead of computing over nothing (both engines)", async () => {
    for (const use of hasStagedPython ? [useJs, usePython] : [useJs]) {
      vi.unstubAllEnvs();
      use();
      expect(await run({ code: "result = sum(len(t) for t in texts.values())" })).toMatchObject({
        success: false,
        error: expect.stringContaining("Pass inputs=[...] (or file) with the code")
      });
    }
  }, 120_000);
});

describe("folder refs in inputs", () => {
  it("lets one sandbox take more refs than files=[...] spawns", () => {
    const inputs = ANALYSIS_TOOLS[0]!.function.parameters as {
      properties: { inputs: { maxItems: number } };
    };
    expect(inputs.properties.inputs.maxItems).toBe(MAX_ANALYSIS_INPUT_FILES);
  });

  it("fails closed on an empty folder and outside the grants", async () => {
    useJs();
    expect(await run({ inputs: ["Leer/"], code: "return 1;" })).toMatchObject({
      success: false,
      error: expect.stringContaining("no analyzable files")
    });
    expect(await run({ inputs: ["/etc/"], code: "return 1;" })).toMatchObject({
      success: false,
      error: expect.stringContaining("escapes")
    });
  });
});

describe("run_analysis texts (JS fallback engine)", () => {
  it("totals a folder of text-only PDFs over texts in one call", async () => {
    useJs();
    const result = await run({
      inputs: ["Rechnungen/"],
      code: [
        "let sum = 0;",
        "for (const text of Object.values(texts)) {",
        "  const m = /Gesamtbetrag:\\s*([\\d.]+,\\d{2})/.exec(text);",
        '  if (m) sum += Number(m[1].replace(/\\./g, "").replace(",", "."));',
        "}",
        "return { count: Object.keys(texts).length, sum, joined: fileText.startsWith('## Rechnung-001') };"
      ].join("\n")
    });
    expect(result).toMatchObject({
      success: true,
      result: { count: INVOICES, sum: TOTAL, joined: true },
      inputCount: INVOICES
    });
    expect(result.inputs).toHaveLength(12);
    expect((result.inputs as Array<{ file: string }>)[0]!.file).toBe("Rechnungen/Rechnung-001.pdf");
  });

  it("tells frame-shaped code where the text is, and answers print-only programs", async () => {
    useJs();
    const empty = await run({
      inputs: ["Rechnungen/Rechnung-001.pdf", "Rechnungen/Rechnung-002.pdf"],
      code: "return Object.keys(dfs).length;"
    });
    expect(empty).toMatchObject({
      success: true,
      result: 0,
      warning: expect.stringContaining("texts")
    });
    const printed = await run({
      inputs: ["Rechnungen/Rechnung-001.pdf"],
      code: "console.log(typeof texts);"
    });
    expect(printed).toMatchObject({ success: true, result: "object" });
  });
});

describe.skipIf(!hasStagedPython)("run_analysis texts (bundled Python)", () => {
  it("totals a folder of text-only PDFs over texts in one call", async () => {
    usePython();
    const result = await run({
      inputs: ["Rechnungen/"],
      code: [
        "import re",
        "total = 0.0",
        "for name, text in texts.items():",
        '    m = re.search(r"Gesamtbetrag:\\s*([\\d.]+,\\d{2})", text)',
        '    total += float(m.group(1).replace(".", "").replace(",", "."))',
        'result = {"count": len(texts), "sum": total, "joined": file_text.startswith("## Rechnung-001")}'
      ].join("\n")
    });
    expect(result).toMatchObject({
      success: true,
      result: { count: INVOICES, sum: TOTAL, joined: true },
      inputCount: INVOICES
    });
  }, 120_000);

  it("profiles texts per input and steers frame-shaped code to texts", async () => {
    usePython();
    const inputs = ["Rechnungen/Rechnung-001.pdf", "Rechnungen/Rechnung-002.pdf"];
    const profile = await run({ inputs });
    expect((profile.result as { texts: Record<string, number> }).texts).toEqual({
      "Rechnung-001": expect.any(Number),
      "Rechnung-002": expect.any(Number)
    });
    const empty = await run({ inputs, code: 'result = f"Anzahl: {len(dfs)}"' });
    expect(empty).toMatchObject({
      success: true,
      result: "Anzahl: 0",
      warning: expect.stringContaining("texts")
    });
    const failed = await run({ inputs, code: "result = df.shape" });
    expect(failed).toMatchObject({
      success: false,
      error: expect.stringContaining("iterate texts.items()")
    });
  }, 120_000);

  it("answers print-only programs and names texts when nothing was set", async () => {
    usePython();
    const inputs = ["Rechnungen/Rechnung-001.pdf", "Rechnungen/Rechnung-002.pdf"];
    expect(await run({ inputs, code: "print(type(texts).__name__)" })).toMatchObject({
      success: true,
      result: "dict"
    });
    expect(await run({ inputs, code: "x = 1" })).toMatchObject({
      success: false,
      error: expect.stringContaining("texts (input name -> extracted text")
    });
  }, 120_000);
});

describe("output_file as the data file deliverables read", () => {
  it("names the inspected source table as the from ref deliverables bind (live eval dash-from-file)", async () => {
    useJs();
    await writeFile(
      path.join(root, "umsatz.csv"),
      "Monat,Umsatz,Kosten\nJanuar,12000,8000\nFebruar,13500,8200\nMärz,15100,8900\n",
      "utf8"
    );
    const inspected = await run({ file: "umsatz.csv" });
    expect(inspected, JSON.stringify(inspected)).toMatchObject({
      success: true,
      analysisOperation: "inspect"
    });
    expect(inspected.dataFile).toContain('from: "umsatz.csv" by reference');
    expect(inspected.dataFile).toContain('layout:"table"|"chart", from}');
    // Only the first look carries it; computing over the file adds nothing.
    const computed = await run({ file: "umsatz.csv", code: "return rows.length;" });
    expect(computed).toMatchObject({ success: true });
    expect(computed.dataFile).toBeUndefined();
    // A text-only document has no table to bind.
    expect((await run({ file: "Rechnungen/Rechnung-001.pdf" })).dataFile).toBeUndefined();
  }, 60_000);

  it("names the from binding and checks every row against the source it cites", async () => {
    useJs();
    const result = await run({
      code: [
        "return [",
        '  {"Rechnung": "R-2025-001", "Betrag": 250, "Quelle": "Rechnungen/Rechnung-001.pdf"},',
        // Re-typed wrongly: the invoice says 287,00.
        '  {"Rechnung": "R-2025-002", "Betrag": 278, "Quelle": "Rechnungen/Rechnung-002.pdf"},',
        "];"
      ].join("\n"),
      output_file: "daten.csv"
    });
    expect(result, JSON.stringify(result)).toMatchObject({ success: true });
    expect(result.dataFile).toContain('from: "daten.csv"');
    expect(result.rowSources).toContain(
      '1/2 rows: a figure appears in the source cited in "Quelle"'
    );
    expect(result.rowSources).toContain("row(s) 2 (Rechnungen/Rechnung-002.pdf: 278)");
    // Records land as a real CSV table (they used to be written as JSON and fail the CSV check).
    const { readFile } = await import("node:fs/promises");
    expect(await readFile(path.join(root, "daten.csv"), "utf8")).toBe(
      "Rechnung,Betrag,Quelle\nR-2025-001,250,Rechnungen/Rechnung-001.pdf\nR-2025-002,278,Rechnungen/Rechnung-002.pdf\n"
    );
  }, 60_000);
});

describe.skipIf(!hasStagedPython)("a script over a folder of documents (bundled Python)", () => {
  it("reads every PDF via read_document, saves one data file with sources, and a workbook binds it", async () => {
    usePython();
    const result = await run({
      code: [
        "import glob, re",
        "rows = []",
        "for path in sorted(glob.glob('Rechnungen/*.pdf'))[:5]:",
        "    text = read_document(path)['text']",
        "    amount = re.search(r'Gesamtbetrag: ([\\d.,]+)', text).group(1)",
        "    rows.append({'Rechnung': re.search(r'R-2025-\\d+', text).group(0),",
        "                 'Betrag': float(amount.replace('.', '').replace(',', '.')), 'Quelle': path})",
        "pd.DataFrame(rows).to_csv(os.path.join(OUT_DIR, 'rechnungen.csv'), index=False)",
        "result = len(rows)"
      ].join("\n")
    });
    expect(result, JSON.stringify(result)).toMatchObject({ success: true, result: 5 });
    expect(result.files).toEqual([
      { path: "artifacts/data/rechnungen.csv", bytes: expect.any(Number) }
    ]);
    expect(result.dataFile).toContain('from: "artifacts/data/rechnungen.csv"');
    expect(result.rowSources).toContain(
      '5/5 rows: a figure appears in the source cited in "Quelle"'
    );

    const { handleSpreadsheetTool } =
      await import("../definitions/handlers/spreadsheet-tool-handlers.js");
    const workbook = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          path: "rechnungen.xlsx",
          sheets: [{ name: "Rechnungen", from: "artifacts/data/rechnungen.csv" }]
        },
        {}
      ))!
    ) as {
      success: boolean;
      dataSources: Array<{ rows: number; rowSources?: { backed: number } }>;
    };
    expect(workbook.success).toBe(true);
    expect(workbook.dataSources[0]).toMatchObject({ rows: 5, rowSources: { backed: 5 } });
  }, 120_000);
});

describe.skipIf(!hasStagedPython)("programs as files (bundled Python)", () => {
  it("keeps the program beside the data it wrote, re-runs it by script, and drafts a long failure", async () => {
    usePython();
    const program = [
      "import glob",
      "rows = [{'Datei': p} for p in sorted(glob.glob('Rechnungen/*.pdf'))[:3]]",
      "pd.DataFrame(rows).to_csv(os.path.join(OUT_DIR, 'liste.csv'), index=False)",
      "result = len(rows)"
    ].join("\n");
    const first = await run({ code: program });
    expect(first, JSON.stringify(first)).toMatchObject({
      success: true,
      script: "artifacts/scripts/liste.py"
    });
    expect(first.writtenPaths).toEqual(
      expect.arrayContaining(["artifacts/data/liste.csv", "artifacts/scripts/liste.py"])
    );

    const rerun = await run({ script: "artifacts/scripts/liste.py" });
    expect(rerun).toMatchObject({ success: true, result: 3, script: "artifacts/scripts/liste.py" });

    const failing = Array.from({ length: 12 }, (_, i) => `x${i} = ${i}`)
      .concat(["result = undefined_name"])
      .join("\n");
    const failed = await run({ code: failing });
    expect(failed.success).toBe(false);
    const draft = `${sessionScratchRel("harbor-7")}/draft.py`;
    expect(failed.error).toContain(`re-run with script: "${draft}"`);
    expect(existsSync(path.join(root, "artifacts/scripts/draft.py"))).toBe(false);
    const { readFile } = await import("node:fs/promises");
    const kept = await readFile(path.join(root, draft), "utf8");
    await writeFile(path.join(root, draft), kept.replace("undefined_name", "x11"));
    expect(await run({ script: draft })).toMatchObject({ success: true, result: 11 });

    const outside = await run({ code: "result = 1", script: "../evil.py" });
    expect(outside).toMatchObject({
      success: false,
      error: expect.stringContaining("artifacts/scripts/")
    });
  }, 120_000);
});

describe.skipIf(!hasStagedPython || process.platform !== "darwin" || !existsSync("/Users/Shared"))(
  "reading an approved folder outside the workspace (bundled Python, OS sandbox required)",
  () => {
    it("refuses an unapproved folder with the read: [...] way out, and reads it once approved", async () => {
      usePython();
      const os = await import("node:os");
      const { setShellSandboxRuntimeConfig } =
        await import("../../sandbox/sandbox-runtime-config.js");
      setShellSandboxRuntimeConfig({ mode: "require", fullNetwork: false });
      const tmp = vi.spyOn(os.default, "tmpdir").mockReturnValue("/Users/Shared");
      const outside = await makeTempDir("mokun-approved-read-");
      tmp.mockRestore();
      await writeFile(path.join(outside, "angebot.txt"), "Gesamt 12.480,00 EUR");
      const code = `result = open(${JSON.stringify(path.join(outside, "angebot.txt"))}).read()`;

      const refused = await run({ code });
      expect(refused.success).toBe(false);
      expect(refused.error).toContain("read: [");
      expect(refused.error).toContain(outside);

      // The permission middleware runs an approved call inside the ambient approval;
      // the handler never trusts `read` on its own.
      const { withExternalReadApproval } = await import("../approval/external-read-approval.js");
      const unapproved = await run({ code, read: [outside] });
      expect(unapproved.success).toBe(false);
      const approved = await withExternalReadApproval([outside], () =>
        run({ code, read: [outside] })
      );
      expect(approved, JSON.stringify(approved)).toMatchObject({
        success: true,
        result: "Gesamt 12.480,00 EUR"
      });
    }, 120_000);
  }
);

describe.skipIf(!hasStagedPython)(
  "relative paths in a chat with a working folder (bundled Python)",
  () => {
    it("resolves relative paths in the working folder, not the session folder (session 2: 0 invoices found)", async () => {
      usePython();
      const { buildWorkspaceGrants } = await import("../sandbox-roots.js");
      const session = await makeTempDir("mokun-chat-session-");
      const output = await handleAnalysisTool(
        "run_analysis",
        {
          code: [
            "import glob",
            "files = sorted(glob.glob('*.pdf'))",
            "pd.DataFrame([{'Datei': f} for f in files]).to_csv(os.path.join(OUT_DIR, 'dateien.csv'), index=False)",
            "result = {'count': len(files), 'workspace': WORKSPACE}"
          ].join("\n")
        },
        {
          workspaceRoot: session,
          grants: buildWorkspaceGrants({ workingFolder: path.join(root, "Rechnungen") })
        }
      );
      const result = JSON.parse(output!) as Record<string, unknown>;
      expect(result, JSON.stringify(result)).toMatchObject({
        success: true,
        result: { count: INVOICES, workspace: session }
      });
      // The data file lands in the session's artifacts, not in the user's folder.
      expect(result.files).toEqual([
        { path: "artifacts/data/dateien.csv", bytes: expect.any(Number) }
      ]);
    }, 120_000);
  }
);

describe.skipIf(!hasStagedPython)("overview of many frames (bundled Python)", () => {
  it("shows cards for the first 12 frames and names the rest instead of overflowing the context", async () => {
    usePython();
    const folder = path.join(root, "Tabellen");
    await mkdir(folder, { recursive: true });
    for (let i = 0; i < 20; i++) {
      await writeFile(path.join(folder, `t${String(i).padStart(2, "0")}.csv`), "a,b\n1,2\n3,4\n");
    }
    const result = await run({ inputs: ["Tabellen/"] });
    expect(result.success, JSON.stringify(result).slice(0, 300)).toBe(true);
    const profile = result.result as {
      frames: Record<string, unknown>;
      moreFrames: Record<string, number>;
      frameCount: number;
    };
    expect(profile.frameCount).toBe(20);
    expect(Object.keys(profile.frames)).toHaveLength(12);
    expect(Object.keys(profile.moreFrames)).toHaveLength(8);
  }, 120_000);
});
