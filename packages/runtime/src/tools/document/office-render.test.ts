import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "./extract-artifact.js";
import { generateCoworkCorpus, type CoworkCorpus } from "./fixtures/cowork-corpus.js";
import { buildMinimalPdf } from "./fixtures/minimal-pdf.js";
import { readPdfUnits } from "./formats/pdf.js";
import { rasterizePdfInBrowser } from "../browser-verify/render-export.js";
import { runWithToolCallSignal } from "../../utils/tool-call-context.js";
import { findLibreOffice, renderOfficeToPdf } from "./office-render.js";
import { setQuickLookForTest } from "./quicklook-render.js";
import { renderDocumentVisionPages } from "./page-render.js";

function chromiumAvailable(): boolean {
  try {
    const require = (
      globalThis.process.getBuiltinModule?.("node:module") as typeof import("node:module")
    ).createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}
/** One colored ellipse per slide, each at its own x (pptxgenjs 16:9 = 10 × 5.625 in). */
async function ellipseDeck(filePath: string, colors: string[]): Promise<void> {
  const PptxGenJS = ((await import("pptxgenjs")) as unknown as { default: new () => EllipseDeck })
    .default;
  const deck = new PptxGenJS();
  colors.forEach((color, i) => {
    const slide = deck.addSlide();
    slide.addShape(deck.ShapeType.ellipse, { x: 1 + i * 2, y: 1, w: 1.5, h: 1.5, fill: { color } });
    slide.addText(`Ellipse slide number ${i + 1}`, { x: 0.5, y: 4, w: 6, h: 0.5 });
  });
  await deck.writeFile({ fileName: filePath });
}
interface EllipseDeck {
  ShapeType: { ellipse: string };
  addSlide(): {
    addShape(shape: string, options: object): void;
    addText(text: string, options: object): void;
  };
  writeFile(options: { fileName: string }): Promise<string>;
}

/** Dominant color at a slide position in inches, on a page rasterized 720 px wide. */
async function colorAt(png: Buffer, xIn: number, yIn: number): Promise<string> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const scale = info.width / 10;
  const offset = (Math.round(yIn * scale) * info.width + Math.round(xIn * scale)) * info.channels;
  const [r, g, b] = [data[offset]!, data[offset + 1]!, data[offset + 2]!];
  if (r > 240 && g > 240 && b > 240) return "white";
  // Shapes pass through sips' color management (FF0000 comes back near 237,65,36).
  if (r - Math.max(g, b) > 120) return "red";
  if (b - Math.max(r, g) > 120) return "blue";
  return `rgb(${r},${g},${b})`;
}

const quickLookRenders =
  process.platform === "darwin" && existsSync("/usr/bin/qlmanage") && chromiumAvailable();

const previousLibreOffice = process.env.MOKUN_LIBREOFFICE;
afterEach(() => {
  setQuickLookForTest(null);
  if (previousLibreOffice === undefined) delete process.env.MOKUN_LIBREOFFICE;
  else process.env.MOKUN_LIBREOFFICE = previousLibreOffice;
});

let corpus: CoworkCorpus;
beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-office-render-corpus-"));
}, 60_000);

/** A stand-in `soffice` that "converts" by copying a prepared PDF into --outdir. */
async function fakeLibreOffice(dir: string): Promise<string> {
  const pdf = path.join(dir, "rendered.pdf");
  await writeFile(
    pdf,
    buildMinimalPdf([{ texts: [{ x: 72, y: 700, text: "Rendered by LibreOffice" }] }])
  );
  const script = path.join(dir, "soffice");
  await writeFile(
    script,
    `#!/bin/sh
out=""; last=""
while [ $# -gt 0 ]; do
  if [ "$1" = "--outdir" ]; then out="$2"; shift; fi
  last="$1"; shift
done
name=$(basename "$last"); cp "${pdf}" "$out/\${name%.*}.pdf"
`
  );
  await chmod(script, 0o755);
  return script;
}

describe("Office renderer chain", () => {
  it("finds LibreOffice through the override and reports it missing honestly", async () => {
    const dir = await makeTempDir("mokun-office-render-lo-");
    process.env.MOKUN_LIBREOFFICE = await fakeLibreOffice(dir);
    expect(findLibreOffice()).toBe(process.env.MOKUN_LIBREOFFICE);
    process.env.MOKUN_LIBREOFFICE = path.join(dir, "missing");
    expect(findLibreOffice()).toBeNull();
    const result = await renderOfficeToPdf(corpus.files.docx, {
      cacheDir: path.join(dir, "cache"),
      engines: ["libreoffice"]
    });
    expect(result).toEqual({ ok: false, tried: ["LibreOffice (not installed)"] });
  });

  it("converts with an installed LibreOffice and caches by content", async () => {
    const dir = await makeTempDir("mokun-office-render-convert-");
    process.env.MOKUN_LIBREOFFICE = await fakeLibreOffice(dir);
    const cacheDir = path.join(dir, "cache");
    const first = await renderOfficeToPdf(corpus.files.pptx, {
      cacheDir,
      engines: ["libreoffice"]
    });
    expect(first).toMatchObject({ ok: true, engine: "libreoffice", cached: false });
    const again = await renderOfficeToPdf(corpus.files.pptx, {
      cacheDir,
      engines: ["libreoffice"]
    });
    expect(again).toMatchObject({ ok: true, engine: "libreoffice", cached: true });
    if (!first.ok) throw new Error("render failed");
    const { units } = await readPdfUnits(first.pdfPath, { ocr: false });
    expect(units[0]!.text).toContain("Rendered by LibreOffice");
  });

  it("falls back to the HTML twin last, and says what it tried when nothing renders", async () => {
    const dir = await makeTempDir("mokun-office-render-twin-");
    const twinPdf = buildMinimalPdf([{ texts: [{ x: 72, y: 700, text: "Twin" }] }]);
    const twin = await renderOfficeToPdf(corpus.files.docx, {
      cacheDir: path.join(dir, "a"),
      engines: ["twin"],
      twin: async () => twinPdf
    });
    expect(twin).toMatchObject({ ok: true, engine: "twin" });
    const none = await renderOfficeToPdf(corpus.files.docx, {
      cacheDir: path.join(dir, "b"),
      engines: ["twin"],
      twin: async () => null
    });
    expect(none).toEqual({ ok: false, tried: ["Mokun's own layout (no fresh spec)"] });
    expect(await renderOfficeToPdf(corpus.files.csv, { cacheDir: dir })).toEqual({
      ok: false,
      tried: [".csv is not an Office format"]
    });
  });
});

/** Running (not a zombie awaiting its reaper, not gone). */
function processAlive(pid: number): boolean {
  try {
    const stat = execFileSync("/bin/ps", ["-o", "stat=", "-p", String(pid)], {
      encoding: "utf8"
    }).trim();
    return stat !== "" && !stat.startsWith("Z");
  } catch {
    return false; // ps exits 1 when the pid is gone
  }
}

/**
 * A stand-in `qlmanage` that hangs the way the orphaned ones did: it ignores
 * SIGTERM (inherited by its grandchild), forks a grandchild, records both pids
 * as `<dir>/pids/<pid>` and waits forever. With `fail`, the slide whose folder
 * is `fail.slide` instead waits until `fail.after` siblings hang, then fails.
 */
async function hangingQuickLook(
  dir: string,
  fail?: { slide: string; after: number }
): Promise<{ binary: string; pidDir: string }> {
  const pidDir = path.join(dir, "pids");
  await mkdir(pidDir, { recursive: true });
  const binary = path.join(dir, "qlmanage");
  const failCase = fail
    ? `case "$last" in */${fail.slide}/*)
  while [ "$(ls "${pidDir}" | wc -l)" -lt ${fail.after} ]; do sleep 0.05; done
  exit 1;;
esac`
    : "";
  await writeFile(
    binary,
    `#!/bin/sh
trap '' TERM
for last; do :; done
${failCase}
sleep 1000 &
echo "$$ $!" > "${pidDir}/$$"
wait
`
  );
  await chmod(binary, 0o755);
  return { binary, pidDir };
}

async function hangingPids(pidDir: string, count: number): Promise<number[]> {
  await vi.waitFor(
    async () => expect((await readdir(pidDir)).length).toBeGreaterThanOrEqual(count),
    {
      timeout: 10_000
    }
  );
  const files = await readdir(pidDir);
  const pids = await Promise.all(files.map((name) => readFile(path.join(pidDir, name), "utf8")));
  return pids.flatMap((line) => line.split(/\s+/).filter(Boolean).map(Number));
}

async function expectAllGone(pids: number[]): Promise<void> {
  expect(pids.length).toBeGreaterThan(0);
  // Direct children are reaped before the render returns; grandchildren got the
  // same group SIGKILL, only their reaping by launchd is asynchronous.
  await vi.waitFor(() => expect(pids.filter(processAlive)).toEqual([]), { timeout: 5_000 });
}

describe.skipIf(process.platform !== "darwin")("Quick Look never outlives its render", () => {
  it("stops a hung qlmanage at the timeout, though it ignores SIGTERM", async () => {
    const dir = await makeTempDir("mokun-office-render-ql-timeout-");
    const fake = await hangingQuickLook(dir);
    // 2 s only leaves the shell time to record its pids under full-suite load;
    // the verdict does not depend on speed — the render returns after the exit.
    setQuickLookForTest({ binary: fake.binary, timeoutMs: 2_000 });
    const result = await renderOfficeToPdf(corpus.files.docx, {
      cacheDir: path.join(dir, "cache"),
      engines: ["quicklook"]
    });
    expect(result).toEqual({ ok: false, tried: ["Quick Look"] });
    await expectAllGone(await hangingPids(fake.pidDir, 1));
  });

  it("a failed slide stops its sibling runs before the deck's folder is removed", async () => {
    const dir = await makeTempDir("mokun-office-render-ql-deck-fail-");
    const file = path.join(dir, "Three.pptx");
    await ellipseDeck(file, ["FF0000", "00AA00", "0000FF"]);
    const fake = await hangingQuickLook(dir, { slide: "slide-3", after: 2 });
    setQuickLookForTest({ binary: fake.binary, timeoutMs: 600_000 });
    const result = await renderOfficeToPdf(file, {
      cacheDir: path.join(dir, "cache"),
      engines: ["quicklook"]
    });
    expect(result).toEqual({ ok: false, tried: ["Quick Look"] });
    await expectAllGone(await hangingPids(fake.pidDir, 2));
  });

  it("a cancelled tool call stops qlmanage and the rest of the chain", async () => {
    const dir = await makeTempDir("mokun-office-render-ql-abort-");
    const fake = await hangingQuickLook(dir);
    setQuickLookForTest({ binary: fake.binary, timeoutMs: 600_000 });
    process.env.MOKUN_LIBREOFFICE = await fakeLibreOffice(dir);
    const controller = new AbortController();
    const render = runWithToolCallSignal(controller.signal, () =>
      renderOfficeToPdf(corpus.files.docx, {
        cacheDir: path.join(dir, "cache"),
        engines: ["quicklook", "libreoffice"]
      })
    );
    const pids = await hangingPids(fake.pidDir, 1);
    controller.abort();
    // LibreOffice would have succeeded; a cancelled call must not start it.
    expect(await render).toEqual({ ok: false, tried: ["Quick Look"] });
    await expectAllGone(pids);
  });
});

describe.skipIf(!quickLookRenders)("Quick Look rendering (macOS + Chromium)", () => {
  it("pages every slide, every sheet (headed by its name) and the Word text", async () => {
    const dir = await makeTempDir("mokun-office-render-ql-");
    const deck = await renderOfficeToPdf(corpus.files.pptx, {
      cacheDir: dir,
      engines: ["quicklook"]
    });
    if (!deck.ok) throw new Error(`deck: ${deck.tried.join(", ")}`);
    const slides = await readPdfUnits(deck.pdfPath, { ocr: false });
    expect(slides.pageCount).toBe((await extractDocumentArtifact(corpus.files.pptx)).units.length);

    const book = await renderOfficeToPdf(corpus.files.xlsx, {
      cacheDir: dir,
      engines: ["quicklook"]
    });
    if (!book.ok) throw new Error(`book: ${book.tried.join(", ")}`);
    const sheets = await readPdfUnits(book.pdfPath, { ocr: false });
    expect(sheets.units.map((unit) => unit.text.split("\n")[0])).toEqual(
      expect.arrayContaining(["Kosten", "Plan 2026"])
    );

    const word = await renderOfficeToPdf(corpus.files.docx, {
      cacheDir: dir,
      engines: ["quicklook"]
    });
    if (!word.ok) throw new Error(`word: ${word.tried.join(", ")}`);
    expect((await readPdfUnits(word.pdfPath, { ocr: false })).units[0]!.text).toContain(
      "Lizenzkosten"
    );
  }, 120_000);

  it("rasterizes the page where a requested sheet starts", async () => {
    const dir = await makeTempDir("mokun-office-render-vision-");
    const rendered = await renderDocumentVisionPages({
      filePath: corpus.files.xlsx,
      indexes: [2],
      cacheDir: dir,
      unitTitles: { 1: "Kosten", 2: "Plan 2026" }
    });
    expect(rendered.warnings).toEqual([]);
    expect(rendered.paths).toHaveLength(1);
  }, 120_000);

  it("renders each slide alone: slide 3 does not inherit slide 1's shape", async () => {
    const dir = await makeTempDir("mokun-office-render-ql-deck-");
    const file = path.join(dir, "Ellipses.pptx");
    await ellipseDeck(file, ["FF0000", "00AA00", "0000FF", "FFAA00"]);
    const deck = await renderOfficeToPdf(file, { cacheDir: dir, engines: ["quicklook"] });
    if (!deck.ok) throw new Error(`deck: ${deck.tried.join(", ")}`);
    const pdf = await readFile(deck.pdfPath);
    const pages = await rasterizePdfInBrowser(pdf, [1, 2, 3, 4], { longEdge: 720 });
    if (!pages) throw new Error("Chromium could not rasterize the deck");
    expect(pages).toHaveLength(4);
    const [first, , third, fourth] = pages.map((entry) => entry.png);
    // Each slide shows its own ellipse (centres at x = 1.75 + 2i in, y = 1.75 in) …
    expect(await colorAt(first!, 1.75, 1.75)).toBe("red");
    expect(await colorAt(third!, 5.75, 1.75)).toBe("blue");
    // … and not the one from two slides earlier (Quick Look's whole-deck HTML appends it).
    expect(await colorAt(third!, 1.75, 1.75)).toBe("white");
    expect(await colorAt(fourth!, 3.75, 1.75)).toBe("white");
    const text = await readPdfUnits(deck.pdfPath, { ocr: false });
    expect(text.units.map((unit) => unit.text.trim())).toEqual(
      [1, 2, 3, 4].map((n) => `Ellipse slide number ${n}`)
    );
  }, 120_000);
});
