/**
 * Platform services adapter: versioned JSON contract with a fake helper,
 * the real macOS helper when it is built, and the inventory rule that nothing
 * else spawns the helper or the legacy OCR / rasterization tools.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { chmod, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  allNodes,
  calleeName,
  lineOf,
  parseSource,
  stringLiterals
} from "../../../../../scripts/release/source-ast.mjs";
import { generateCoworkCorpus } from "./fixtures/cowork-corpus.js";
import {
  editPdf,
  getPlatformCapabilities,
  ocrImage,
  ocrPdfPages,
  rasterizePdfPages,
  resetPlatformCapabilities,
  transcribeMedia
} from "./platform-services.js";
import { lastWhisperProgress } from "../../speech/transcribe-whisper.js";
import { runWithToolCallSignal } from "../../utils/tool-call-context.js";
import { opClass, resolveDeadline } from "../../utils/learned-deadline.js";
import {
  runWithToolProgress,
  type ToolProgressUpdate
} from "../../display-catalog/tool-progress.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// `.build/release` links to the current build system's output (a fixed triple path went stale).
const REAL_HELPER = path.resolve(HERE, "../../../../platform-helper/.build/release/mokun-platform");

const previous = process.env.MOKUN_PLATFORM_HELPER;
afterEach(() => {
  if (previous === undefined) delete process.env.MOKUN_PLATFORM_HELPER;
  else process.env.MOKUN_PLATFORM_HELPER = previous;
  resetPlatformCapabilities();
});

async function fakeHelper(body: string): Promise<string> {
  const dir = await makeTempDir("mokun-fake-helper-");
  const file = path.join(dir, "mokun-platform");
  await writeFile(file, `#!/usr/bin/env node\n${body}\n`);
  await chmod(file, 0o755);
  return file;
}

describe("platform services contract", () => {
  it("uses the helper's capabilities and OCR pages (contract v1)", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd, raw] = process.argv.slice(2);
      const req = raw ? JSON.parse(raw) : {};
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { ocr: { available: true, engine: "vision" } } }));
      } else if (cmd === "ocr") {
        console.log(JSON.stringify({ version: 1, ok: true, pages: req.pages.map((p) => ({ page: p, text: "page " + p + " " + (req.languages || []).join(","), engine: "vision" })) }));
      }
    `);
    resetPlatformCapabilities();
    expect((await getPlatformCapabilities()).ocr).toEqual({ available: true, engine: "vision" });
    const pages = await ocrPdfPages("/tmp/any.pdf", [2, 5], { languages: ["de"] });
    expect(pages).toEqual([
      { page: 2, text: "page 2 de", engine: "vision" },
      { page: 5, text: "page 5 de", engine: "vision" }
    ]);
  });

  it("learns the OCR deadline from completed helper calls, keeping the 120 s prior until then", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd, raw] = process.argv.slice(2);
      const req = raw ? JSON.parse(raw) : {};
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { ocr: { available: true, engine: "vision" } } }));
      } else if (cmd === "ocr") {
        console.log(JSON.stringify({ version: 1, ok: true, pages: req.pages.map((p) => ({ page: p, text: "page " + p, engine: "vision" })) }));
      }
    `);
    resetPlatformCapabilities();
    const bounds = { floorMs: 120_000, ceilingMs: 600_000, priorMs: 120_000 };
    const before = resolveDeadline(opClass("platform", "ocr"), bounds);
    expect(before.ms).toBe(120_000);
    await ocrPdfPages("/tmp/any.pdf", [1], {});
    const after = resolveDeadline(opClass("platform", "ocr"), bounds);
    expect(after.samples).toBe(before.samples + 1);
    expect(after.ms).toBe(120_000);
  });

  it("retries poorly read pages once at high resolution and marks pages that stay poor", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd, raw] = process.argv.slice(2);
      const req = raw ? JSON.parse(raw) : {};
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { ocr: { available: true, engine: "vision" } } }));
      } else if (cmd === "ocr") {
        const hi = req.dpi === 450;
        // page 1 reads well; page 2 improves at 450 dpi; page 3 stays poor; page 4 is a stamp (few words).
        const share = { 1: 0.98, 2: hi ? 0.93 : 0.4, 3: hi ? 0.35 : 0.3, 4: 0 };
        console.log(JSON.stringify({ version: 1, ok: true, pages: req.pages.map((p) => ({
          page: p, text: (hi ? "hi " : "lo ") + p, engine: "vision", knownWordShare: share[p], words: p === 4 ? 2 : 40
        })) }));
      }
    `);
    resetPlatformCapabilities();
    const pages = await ocrPdfPages("/tmp/any.pdf", [1, 2, 3, 4]);
    expect(pages.map((p) => [p.page, p.text, p.lowQuality ?? false])).toEqual([
      [1, "lo 1", false],
      [2, "hi 2", false],
      [3, "hi 3", true],
      [4, "lo 4", false]
    ]);
  });

  it("escalates thin lines of a page the dictionary cannot judge and keeps the better read", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd, raw] = process.argv.slice(2);
      const req = raw ? JSON.parse(raw) : {};
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { ocr: { available: true, engine: "vision" } } }));
      } else if (cmd === "ocr") {
        const hi = req.dpi === 450;
        // page 1: thin lines, retry reads better; page 2: normal lines; page 3: thin, retry reads worse.
        const reads = { 1: [21, 0.19, 31, 0.41], 2: [48, 0.41, 72, 0.43], 3: [21, 0.3, 31, 0.2] };
        console.log(JSON.stringify({ version: 1, ok: true, pages: req.pages.map((p) => ({
          page: p, text: (hi ? "hi " : "lo ") + p, engine: "vision", knownWordShare: 1, words: 0,
          lineHeightPx: reads[p][hi ? 2 : 0], confidence: reads[p][hi ? 3 : 1]
        })) }));
      }
    `);
    resetPlatformCapabilities();
    const pages = await ocrPdfPages("/tmp/any.pdf", [1, 2, 3]);
    expect(pages.map((p) => [p.page, p.text, p.lowQuality ?? false])).toEqual([
      [1, "hi 1", true],
      [2, "lo 2", false],
      [3, "lo 3", true]
    ]);
  });

  it("OCRs a long scan in page batches and shows which pages it reads", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd, raw] = process.argv.slice(2);
      const req = raw ? JSON.parse(raw) : {};
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { ocr: { available: true, engine: "vision" } } }));
      } else if (cmd === "ocr") {
        console.log(JSON.stringify({ version: 1, ok: true, pages: req.pages.map((p) => ({ page: p, text: "batch of " + req.pages.length, engine: "vision" })) }));
      }
    `);
    resetPlatformCapabilities();
    const updates: ToolProgressUpdate[] = [];
    const wanted = Array.from({ length: 20 }, (_, index) => index + 1);
    const pages = await runWithToolProgress(
      (update) => updates.push(update),
      () => ocrPdfPages("/tmp/scan.pdf", wanted)
    );
    expect(pages.map((page) => page.page)).toEqual(wanted);
    expect(pages.map((page) => page.text)).toEqual([
      ...Array<string>(16).fill("batch of 8"),
      ...Array<string>(4).fill("batch of 4")
    ]);
    expect(updates.map((update) => update.activity)).toEqual([
      "Reading scanned pages 1–8 of 20 (OCR) · scan.pdf",
      "Reading scanned pages 9–16 of 20 (OCR) · scan.pdf",
      "Reading scanned pages 17–20 of 20 (OCR) · scan.pdf"
    ]);
  });

  it("rejects an unknown contract version instead of trusting its output", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd] = process.argv.slice(2);
      if (cmd === "capabilities") console.log(JSON.stringify({ version: 1, ok: true, capabilities: { ocr: { available: true, engine: "vision" } } }));
      else console.log(JSON.stringify({ version: 99, ok: true, pages: [{ page: 1, text: "fake" }] }));
    `);
    resetPlatformCapabilities();
    await expect(ocrPdfPages("/tmp/any.pdf", [1])).rejects.toThrow(/contract v99/);
  });

  it("a cancelled call stops its helper or its wait for a slot, and frees the slot", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd, raw] = process.argv.slice(2);
      const req = raw ? JSON.parse(raw) : {};
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { ocr: { available: true, engine: "vision" } } }));
      } else if (req.path.includes("slow")) {
        setTimeout(() => {}, 60_000);
      } else {
        console.log(JSON.stringify({ version: 1, ok: true, pages: [{ page: 1, text: req.path, engine: "vision" }] }));
      }
    `);
    resetPlatformCapabilities();
    const first = new AbortController();
    const second = new AbortController();
    const queued = new AbortController();
    const settled = (run: Promise<unknown>) => run.then(String, (error: unknown) => String(error));
    // Both slots taken by hanging helpers; a third call queues behind them.
    const a = settled(runWithToolCallSignal(first.signal, () => ocrImage("/tmp/slow-a.png")));
    const b = settled(runWithToolCallSignal(second.signal, () => ocrImage("/tmp/slow-b.png")));
    const c = settled(runWithToolCallSignal(queued.signal, () => ocrImage("/tmp/c.png")));
    // Their capability waits resume first; after this all three hold or wait for a slot.
    await getPlatformCapabilities();
    await new Promise((resolve) => setImmediate(resolve));
    queued.abort();
    expect(await c).toMatch(/cancelled while waiting for a slot/);
    first.abort();
    expect(await a).toMatch(/cancelled/);
    // The cancelled helper's slot is free again.
    expect((await ocrImage("/tmp/d.png")).text).toBe("/tmp/d.png");
    second.abort();
    expect(await b).toMatch(/cancelled/);
  }, 30_000);

  it("sends a stdin request (PDF passwords) without putting it on the command line", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd, raw] = process.argv.slice(2);
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { "pdf-edit": { available: true, engine: "pdfkit" } } }));
      } else {
        let input = "";
        process.stdin.on("data", (d) => (input += d)).on("end", () => {
          const req = JSON.parse(input);
          console.log(JSON.stringify({ version: 1, ok: true, pages: 1, changes: [raw, req.ops[0].password], failed: [], outputs: [req.out], written: true }));
        });
      }
    `);
    resetPlatformCapabilities();
    const result = await editPdf("/tmp/in.pdf", "/tmp/out.pdf", [
      { op: "decrypt", password: "pw" }
    ]);
    expect(result.changes).toEqual(["-", "pw"]);
    expect(result.outputs).toEqual(["/tmp/out.pdf"]);
  });

  it("reports unavailable honestly when the helper says so and no portable tier exists", async () => {
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      console.log(JSON.stringify({ version: 1, ok: true, capabilities: { transcribe: { available: false, reason: "not implemented" } } }));
    `);
    resetPlatformCapabilities();
    const caps = await getPlatformCapabilities();
    // The helper's "no" stands unless a portable tier exists (whisper.cpp staged in this checkout).
    const { whisperAvailable } = await import("../../speech/transcribe-whisper.js");
    expect(caps.transcribe).toEqual(
      whisperAvailable()
        ? { available: true, engine: "whisper" }
        : { available: false, reason: "not implemented" }
    );
    expect(caps["pdf-edit"].available).toBe(false);
  });
});

describe.skipIf(process.platform !== "darwin" || !existsSync(REAL_HELPER))(
  "real macOS helper",
  () => {
    it("OCRs only the scanned page of a mixed PDF and rasterizes pages", async () => {
      process.env.MOKUN_PLATFORM_HELPER = REAL_HELPER;
      resetPlatformCapabilities();
      const corpus = await generateCoworkCorpus(await makeTempDir("mokun-helper-corpus-"));
      if (!corpus.hasScan) return;
      const caps = await getPlatformCapabilities();
      expect(caps.ocr.engine).toBe("vision");
      const [page] = await ocrPdfPages(corpus.files.mixedPdf, [2], { languages: ["de", "en"] });
      expect(page?.text).toContain("Rechnung Nr. 4711");
      expect(page?.text).toContain("2.450 EUR");
      const outDir = await makeTempDir("mokun-helper-raster-");
      const raster = await rasterizePdfPages(corpus.files.pdf, [1, 2], { outDir, longEdge: 1280 });
      expect(raster.sized).toBe(true);
      expect(raster.pages.map((p) => p.page)).toEqual([1, 2]);
      expect(statSync(raster.pages[0]!.path).size).toBeGreaterThan(1_000);
    }, 120_000);
  }
);

describe("portable tier (no helper): pdf.js in Chromium + PP-OCRv5", () => {
  it("renders and OCRs the scanned page of a mixed PDF without the helper", async () => {
    process.env.MOKUN_PLATFORM_HELPER = path.join(HERE, "no-such-helper");
    resetPlatformCapabilities();
    const caps = await getPlatformCapabilities();
    if (!caps["rasterize-pdf"].available || !caps.ocr.available) return; // no Chromium / models in this checkout
    expect(caps["rasterize-pdf"].engine).toBe("chromium-pdfjs");
    expect(caps.ocr.engine).toBe("ppocr");
    const corpus = await generateCoworkCorpus(await makeTempDir("mokun-portable-corpus-"));
    expect(corpus.hasScan).toBe(true);
    const [page] = await ocrPdfPages(corpus.files.mixedPdf, [2], { languages: ["de", "en"] });
    expect(page?.engine).toBe("ppocr-latin");
    expect(page?.text).toContain("Rechnung Nr. 4711");
    expect(page?.text).toContain("2.450 EUR");
    const outDir = await makeTempDir("mokun-portable-raster-");
    const raster = await rasterizePdfPages(corpus.files.pdf, [1, 2], { outDir, longEdge: 1280 });
    expect(raster).toMatchObject({ engine: "chromium-pdfjs", sized: true });
    expect(raster.pages.map((p) => p.page)).toEqual([1, 2]);
  }, 180_000);
});

describe("portable transcription (no helper): whisper.cpp", () => {
  it("transcribes speech with timestamps through the adapter", async () => {
    const { whisperAvailable } = await import("../../speech/transcribe-whisper.js");
    if (process.platform !== "darwin" || !whisperAvailable()) return; // `say` makes the fixture; needs a staged whisper-cli
    process.env.MOKUN_PLATFORM_HELPER = path.join(HERE, "no-such-helper");
    resetPlatformCapabilities();
    expect((await getPlatformCapabilities()).transcribe).toEqual({
      available: true,
      engine: "whisper"
    });
    const dir = await makeTempDir("mokun-whisper-");
    const speech = path.join(dir, "Notiz.aiff");
    // A German voice by name: the system default speaks German text in its own language.
    try {
      execFileSync("say", [
        "-v",
        "Anna",
        "-o",
        speech,
        "Die Lizenzkosten betragen dreizehntausendachthundert Euro."
      ]);
    } catch {
      return; // no German voice installed
    }
    const updates: ToolProgressUpdate[] = [];
    const transcript = await runWithToolProgress(
      (update) => updates.push(update),
      () => transcribeMedia(speech, { languages: ["de"] })
    );
    expect(updates.map((update) => update.activity)).toEqual(
      expect.arrayContaining([
        "Transcribing Notiz.aiff",
        "Converting Notiz.aiff for transcription",
        "Transcribing Notiz.aiff · 100%"
      ])
    );
    expect(transcript.locale).toBe("de");
    expect(transcript.segments.map((s) => s.text).join(" ")).toMatch(
      /Lizenzkosten betragen 13[.\s]?800 Euro/
    );
    expect(transcript.segments[0]!.end).toBeGreaterThan(1);
  }, 180_000);

  it("transcribes an undeclared recording in its own language", async () => {
    const { whisperAvailable } = await import("../../speech/transcribe-whisper.js");
    if (process.platform !== "darwin" || !whisperAvailable()) return;
    process.env.MOKUN_PLATFORM_HELPER = path.join(HERE, "no-such-helper");
    resetPlatformCapabilities();
    const speech = path.join(await makeTempDir("mokun-whisper-"), "Note.aiff");
    try {
      execFileSync("say", [
        "-v",
        "Thomas",
        "-o",
        speech,
        "Bonjour, ceci est un court enregistrement."
      ]);
    } catch {
      return; // no French voice installed
    }
    const transcript = await transcribeMedia(speech);
    expect(transcript).toMatchObject({ locale: "fr", languageSource: "detected" });
    expect(transcript.languageConfidence).toBeGreaterThan(0.5);
  }, 180_000);
});

describe("lastWhisperProgress", () => {
  it("reads the newest -pp percentage of a stderr chunk", () => {
    expect(
      lastWhisperProgress(
        "whisper_print_progress_callback: progress =  5%\nwhisper_print_progress_callback: progress =  10%\n"
      )
    ).toBe(10);
    expect(lastWhisperProgress("whisper_full: processing 30 samples")).toBeNull();
  });
});

/** Retired OCR / rasterization tools named as a command: `resolveTool("gs")`, `execFile…("gs")`, `["gs", …]`. */
function retiredToolReferences(sf: ts.SourceFile): number[] {
  const retired = (node: ts.Node | undefined): boolean =>
    node !== undefined && ts.isStringLiteralLike(node) && /^(?:gs|tesseract)$/.test(node.text);
  const lines: number[] = [];
  for (const node of allNodes(sf)) {
    if (ts.isCallExpression(node)) {
      const name = calleeName(node) ?? "";
      if ((name === "resolveTool" || name.startsWith("execFile")) && retired(node.arguments[0])) {
        lines.push(lineOf(sf, node));
      }
    } else if (ts.isArrayLiteralExpression(node) && retired(node.elements[0])) {
      lines.push(lineOf(sf, node));
    }
  }
  return lines;
}

function spellsHelperName(sf: ts.SourceFile): boolean {
  return stringLiterals(sf).some(({ text }) => text === "mokun-platform");
}

describe("platform services inventory", () => {
  it("nothing outside the adapter spawns the helper; tesseract and ghostscript are gone", () => {
    const root = path.resolve(HERE, "../..");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
          if (name !== "node_modules" && name !== "__snapshots__") walk(full);
          continue;
        }
        if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
        const sf = parseSource(readFileSync(full, "utf8"), full);
        // No module (the adapter included) may bring the retired OCR / rasterization tools back.
        if (retiredToolReferences(sf).length > 0) {
          offenders.push(`${path.relative(root, full)} (tesseract/gs)`);
        }
        if (!full.endsWith(path.join("document", "platform-helper.ts")) && spellsHelperName(sf)) {
          offenders.push(path.relative(root, full));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });

  it("recognizes the retired tool names and the helper name in code only", () => {
    const parse = (text: string): ts.SourceFile => parseSource(text, "probe.ts");
    expect(retiredToolReferences(parse('resolveTool("gs");'))).toEqual([1]);
    expect(retiredToolReferences(parse('await execFileAsync("tesseract", args);'))).toEqual([1]);
    expect(retiredToolReferences(parse('const argv = ["gs", "-q"];'))).toEqual([1]);
    expect(retiredToolReferences(parse('// resolveTool("gs")\nresolveTool("pdftoppm");'))).toEqual(
      []
    );
    expect(spellsHelperName(parse('spawn("mokun-platform", []);'))).toBe(true);
    expect(spellsHelperName(parse("// mokun-platform is the helper\nconst a = 1;"))).toBe(false);
  });
});

describe("iWork export (Phase 12)", () => {
  it("reads a .numbers file through the helper's export, and says how to export when no exporter exists", async () => {
    const { copyFile } = await import("node:fs/promises");
    const { generateCoworkCorpus } = await import("./fixtures/cowork-corpus.js");
    const { extractDocumentArtifactUncached } = await import("./extract-artifact.js");
    const corpus = await generateCoworkCorpus(await makeTempDir("mokun-iwork-corpus-"));
    const numbers = path.join(await makeTempDir("mokun-iwork-"), "Budget.numbers");
    await copyFile(corpus.files.xlsx, numbers); // bytes are a zip, like a real .numbers
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const fs = require("node:fs"); const path = require("node:path");
      const [cmd, raw] = process.argv.slice(2);
      const req = raw ? JSON.parse(raw) : {};
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { "iwork-export": { available: true, engine: "iwork-apps" } } }));
      } else if (cmd === "iwork-export") {
        const out = path.join(req.outDir, "Budget.xlsx");
        fs.copyFileSync(${JSON.stringify(corpus.files.xlsx)}, out);
        console.log(JSON.stringify({ version: 1, ok: true, path: out, format: "xlsx" }));
      }
    `);
    resetPlatformCapabilities();
    const artifact = await extractDocumentArtifactUncached(numbers);
    expect(artifact.kind).toBe("spreadsheet");
    expect(artifact.text).toContain("Lizenzkosten");

    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      console.log(JSON.stringify({ version: 1, ok: true, capabilities: { "iwork-export": { available: false, reason: "Numbers, Pages and Keynote are not installed" } } }));
    `);
    resetPlatformCapabilities();
    const missing = await extractDocumentArtifactUncached(numbers);
    expect(missing.extractionOutcome).toBe("unavailable");
    expect(missing.error).toContain("File → Export To → Excel");
  }, 60_000);
});

describe("audio / video transcripts (Phase 12)", () => {
  it("turns transcript segments into t= sections a ref can open", async () => {
    const { extractDocumentArtifactUncached } = await import("./extract-artifact.js");
    const { readDocumentWindow } = await import("./read-window.js");
    const { parseRefAnchor } = await import("../../utils/document-ref.js");
    const call = path.join(await makeTempDir("mokun-media-"), "Call.m4a");
    await writeFile(call, Buffer.from("fake audio"));
    process.env.MOKUN_PLATFORM_HELPER = await fakeHelper(`
      const [cmd] = process.argv.slice(2);
      if (cmd === "capabilities") {
        console.log(JSON.stringify({ version: 1, ok: true, capabilities: { transcribe: { available: true, engine: "speech-analyzer" } } }));
      } else if (cmd === "transcribe") {
        console.log(JSON.stringify({ version: 1, ok: true, locale: "de-DE", duration: 300, segments: [
          { start: 1.2, end: 5, text: "Guten Morgen zusammen." },
          { start: 65, end: 70, text: "Erster Punkt: Lizenzen." },
          { start: 190.5, end: 196, text: "Zweiter Punkt: Budget 2026." }
        ] }));
      }
    `);
    resetPlatformCapabilities();
    const artifact = await extractDocumentArtifactUncached(call);
    expect(artifact.kind).toBe("media");
    expect(artifact.units.map((u) => u.ref)).toEqual(["t=00:00:01", "t=00:03:10"]);
    expect(artifact.units[0]!.text).toContain("[transcript · de-DE · 300 s]");
    expect(artifact.units[0]!.text).toMatch(/\[language · (detected|system)/);
    expect(artifact.units[0]!.text).toContain("[00:01:05] Erster Punkt: Lizenzen.");
    const window = readDocumentWindow(artifact, {
      file: "Call.m4a",
      anchor: parseRefAnchor("t=00:03:30")
    });
    expect(window).toContain("Zweiter Punkt: Budget 2026.");
    expect(window).not.toContain("Guten Morgen");
  });

  const helperBuilt = existsSync(REAL_HELPER) && existsSync("/usr/bin/say");
  it.skipIf(!helperBuilt)(
    "transcribes real speech with the macOS helper (German model installed)",
    async () => {
      const { execFileSync } = await import("node:child_process");
      const { transcribeMedia } = await import("./platform-services.js");
      process.env.MOKUN_PLATFORM_HELPER = REAL_HELPER;
      resetPlatformCapabilities();
      const audio = path.join(await makeTempDir("mokun-say-"), "speech.aiff");
      try {
        execFileSync("/usr/bin/say", [
          "-v",
          "Anna",
          "-o",
          audio,
          "Die Lizenzkosten steigen um zehn Prozent."
        ]);
      } catch {
        return; // no German voice installed
      }
      try {
        const transcript = await transcribeMedia(audio, { languages: ["de"] });
        expect(transcript.segments.map((s) => s.text).join(" ")).toMatch(
          /Lizenzkosten steigen um (zehn|10) ?(Prozent|%)/
        );
      } catch (error) {
        // No German speech model installed on this machine: the helper says so instead of downloading in a test.
        expect(String(error)).toMatch(/not installed|no speech model/);
      }
    },
    120_000
  );
});
