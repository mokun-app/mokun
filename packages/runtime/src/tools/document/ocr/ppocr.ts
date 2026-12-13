/**
 * Portable OCR tier: PP-OCRv5 on
 * onnxruntime-node — text detection (DB) + a recognizer per script, bundled
 * (`scripts/ocr-model-pin.json`, staged into `runtime/models/ppocr-v5`). The
 * platform-services adapter is the only caller; macOS keeps Vision first.
 *
 * Pipeline: image → BGR, ImageNet-normalized, sides multiple of 32 → DB
 * probability map → connected components above 0.3, scored ≥ 0.6, unclipped
 * (ratio 1.5) → each box cropped to height 48 → CTC greedy decode with the
 * script's dictionary → lines grouped by vertical overlap. The script comes from the
 * language hint; a page without one is read by every bundled recognizer on its
 * largest boxes and takes the most confident (`ppocr-script.ts`).
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DETECTABLE_SCRIPTS, pickScript, sampleBoxes, type ScriptScore } from "./ppocr-script.js";

const REPO = "monkt/paddleocr-onnx";
const DET_LIMIT_SIDE = 1280;
// DB post-process values of the PP-OCRv5 detector (`thresh`, `box_thresh`, `unclip_ratio` in its inference.yml).
// @provenance external
const DET_THRESHOLD = 0.3;
// @provenance external
const BOX_THRESHOLD = 0.6;
// @provenance external
const UNCLIP_RATIO = 1.5;
// Recognizer input height of PP-OCRv5 (`rec_image_shape` 3x48x320).
// @provenance external
const REC_HEIGHT = 48;
const REC_MAX_WIDTH = 2400;
/** Mean recognition confidence below this marks a page as read poorly. */
export const PPOCR_LOW_CONFIDENCE = 0.8;

export type PpocrScript =
  | "latin"
  | "english"
  | "eslav"
  | "greek"
  | "arabic"
  | "hindi"
  | "tamil"
  | "telugu"
  | "thai"
  | "korean"
  | "chinese";

const SCRIPT_BY_LANGUAGE: Record<string, PpocrScript> = {
  ru: "eslav",
  uk: "eslav",
  bg: "eslav",
  be: "eslav",
  sr: "eslav",
  mk: "eslav",
  el: "greek",
  ar: "arabic",
  fa: "arabic",
  ur: "arabic",
  hi: "hindi",
  mr: "hindi",
  ne: "hindi",
  sa: "hindi",
  ta: "tamil",
  te: "telugu",
  th: "thai",
  ko: "korean",
  zh: "chinese",
  ja: "chinese"
};

/** The recognizer for the document's languages (Latin when they name no other script; English-only text gets the English model). */
export function scriptForLanguages(languages: readonly string[] | undefined): PpocrScript {
  const primary = (languages ?? []).map((l) => l.toLowerCase().split(/[-_]/)[0]!);
  for (const language of primary)
    if (SCRIPT_BY_LANGUAGE[language]) return SCRIPT_BY_LANGUAGE[language];
  return primary.length > 0 && primary.every((l) => l === "en") ? "english" : "latin";
}

/** Model root: MOKUN_OCR_MODEL_DIR, the bundle's runtime/models/ppocr-v5, or the dev cache of the pinned revision. */
export function ppocrModelDir(): string | null {
  const override = process.env.MOKUN_OCR_MODEL_DIR?.trim();
  if (override)
    return existsSync(path.join(override, "detection", "v5", "det.onnx")) ? override : null;
  const resources = process.env.MOKUN_RESOURCES?.trim();
  const candidates = resources ? [path.join(resources, "runtime", "models", "ppocr-v5")] : [];
  // In a source checkout the dev cache counts too; an installed bundle has only the staged models.
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../..");
  const pinFile = path.join(repoRoot, "scripts", "ocr-model-pin.json");
  if (existsSync(pinFile)) {
    const pin = JSON.parse(readFileSync(pinFile, "utf8")) as { revision: string };
    candidates.push(path.join(repoRoot, ".cache", "ocr-model", REPO, pin.revision));
  }
  return (
    candidates.find((dir) => existsSync(path.join(dir, "detection", "v5", "det.onnx"))) ?? null
  );
}

type Ort = typeof import("onnxruntime-node");
type Session = Awaited<ReturnType<Ort["InferenceSession"]["create"]>>;
const sessions = new Map<string, Promise<Session>>();
const dictionaries = new Map<string, string[]>();

async function session(file: string): Promise<{ ort: Ort; session: Session }> {
  const ort = (await import("onnxruntime-node")) as Ort;
  if (!sessions.has(file))
    sessions.set(file, ort.InferenceSession.create(file, { graphOptimizationLevel: "all" }));
  return { ort, session: await sessions.get(file)! };
}

function dictionary(file: string): string[] {
  if (!dictionaries.has(file))
    dictionaries.set(
      file,
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .filter((line, i, all) => line.length > 0 || i < all.length - 1)
    );
  return dictionaries.get(file)!;
}

export interface RgbImage {
  data: Buffer;
  width: number;
  height: number;
}

async function decodeRgb(
  bytes: Buffer,
  resize?: { width: number; height: number }
): Promise<RgbImage> {
  const { default: sharp } = await import("sharp");
  let pipeline = sharp(bytes).rotate().removeAlpha().toColourspace("srgb");
  if (resize) pipeline = pipeline.resize(resize.width, resize.height, { fit: "fill" });
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** DB post-processing: components of the thresholded map, scored, unclipped, in map coordinates. */
export function boxesFromProbability(prob: Float32Array, width: number, height: number): Box[] {
  const seen = new Uint8Array(width * height);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < prob.length; start++) {
    if (seen[start] || prob[start]! < DET_THRESHOLD) continue;
    let minX = width,
      minY = height,
      maxX = 0,
      maxY = 0,
      sum = 0,
      count = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const at = stack.pop()!;
      const x = at % width;
      const y = (at - x) / width;
      sum += prob[at]!;
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (const next of [
        x > 0 ? at - 1 : -1,
        x < width - 1 ? at + 1 : -1,
        y > 0 ? at - width : -1,
        y < height - 1 ? at + width : -1
      ]) {
        if (next >= 0 && !seen[next] && prob[next]! >= DET_THRESHOLD) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    if (Math.min(w, h) < 3 || sum / count < BOX_THRESHOLD) continue;
    const grow = (w * h * UNCLIP_RATIO) / (2 * (w + h));
    boxes.push({
      x: Math.max(0, minX - grow),
      y: Math.max(0, minY - grow),
      w: Math.min(width, w + 2 * grow),
      h: Math.min(height, h + 2 * grow)
    });
  }
  return boxes;
}

/** CTC greedy decode: argmax per step, repeats collapsed, blank (0) dropped; index past the dictionary is a space. */
export function ctcDecode(
  logits: Float32Array,
  steps: number,
  classes: number,
  dict: readonly string[]
): { text: string; confidence: number } {
  let text = "";
  let previous = -1;
  let confidence = 0;
  let kept = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    let bestValue = -Infinity;
    for (let c = 0; c < classes; c++) {
      const value = logits[t * classes + c]!;
      if (value > bestValue) {
        bestValue = value;
        best = c;
      }
    }
    if (best !== 0 && best !== previous) {
      text += best - 1 < dict.length ? dict[best - 1]! : " ";
      confidence += bestValue;
      kept += 1;
    }
    previous = best;
  }
  return { text, confidence: kept ? confidence / kept : 0 };
}

export interface PpocrResult {
  text: string;
  lines: Array<{ text: string; confidence: number; box: Box }>;
  /** Mean recognition confidence of the kept text (0–1). */
  confidence: number;
  script: PpocrScript;
}

export interface DetectedPage {
  original: RgbImage;
  boxes: Box[];
}

/** Text detection: the page image and its text boxes in original pixel coordinates. */
export async function detectPage(root: string, bytes: Buffer): Promise<DetectedPage> {
  const original = await decodeRgb(bytes);
  const scale = Math.min(1, DET_LIMIT_SIDE / Math.max(original.width, original.height));
  const detW = Math.max(32, Math.round((original.width * scale) / 32) * 32);
  const detH = Math.max(32, Math.round((original.height * scale) / 32) * 32);
  const det = await decodeRgb(bytes, { width: detW, height: detH });
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const input = new Float32Array(3 * detW * detH);
  for (let i = 0; i < detW * detH; i++) {
    // BGR channel order (PaddleOCR reads with OpenCV), ImageNet mean/std as PaddleOCR applies them.
    for (let c = 0; c < 3; c++)
      input[c * detW * detH + i] = (det.data[i * 3 + (2 - c)]! / 255 - mean[c]!) / std[c]!;
  }
  const detector = await session(path.join(root, "detection", "v5", "det.onnx"));
  const detOut = await detector.session.run({
    x: new detector.ort.Tensor("float32", input, [1, 3, detH, detW])
  });
  const map = detOut[detector.session.outputNames[0]!]!;
  const boxes = boxesFromProbability(map.data as Float32Array, detW, detH).map((b) => ({
    x: b.x * (original.width / detW),
    y: b.y * (original.height / detH),
    w: b.w * (original.width / detW),
    h: b.h * (original.height / detH)
  }));
  return { original, boxes };
}

/** One box through one script's recognizer; null when the crop is degenerate or nothing was read. */
export async function recognizeBox(
  root: string,
  original: RgbImage,
  box: Box,
  script: PpocrScript
): Promise<BoxRead> {
  const left = Math.max(0, Math.floor(box.x));
  const top = Math.max(0, Math.floor(box.y));
  const cropW = Math.min(original.width - left, Math.ceil(box.w));
  const cropH = Math.min(original.height - top, Math.ceil(box.h));
  if (cropW < 2 || cropH < 2) return null;
  const recognizer = await session(path.join(root, "languages", script, "rec.onnx"));
  const dict = dictionary(path.join(root, "languages", script, "dict.txt"));
  const { default: sharp } = await import("sharp");
  const recW = Math.min(REC_MAX_WIDTH, Math.max(16, Math.round((REC_HEIGHT * cropW) / cropH)));
  const { data } = await sharp(original.data, {
    raw: { width: original.width, height: original.height, channels: 3 }
  })
    .extract({ left, top, width: cropW, height: cropH })
    .resize(recW, REC_HEIGHT, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rec = new Float32Array(3 * recW * REC_HEIGHT);
  for (let i = 0; i < recW * REC_HEIGHT; i++) {
    for (let c = 0; c < 3; c++)
      rec[c * recW * REC_HEIGHT + i] = (data[i * 3 + (2 - c)]! / 255 - 0.5) / 0.5;
  }
  const out = await recognizer.session.run({
    x: new recognizer.ort.Tensor("float32", rec, [1, 3, REC_HEIGHT, recW])
  });
  const logits = out[recognizer.session.outputNames[0]!]!;
  const [, steps, classes] = logits.dims as [number, number, number];
  const decoded = ctcDecode(logits.data as Float32Array, steps, classes, dict);
  const text = decoded.text.trim();
  return text ? { text, confidence: decoded.confidence } : null;
}

type BoxRead = { text: string; confidence: number } | null;

/**
 * Script of a page without a language hint: every bundled recognizer reads the largest boxes and `pickScript`
 * chooses. The sample readings come back so the page recognition does not repeat them.
 */
async function detectScript(
  root: string,
  page: DetectedPage
): Promise<{ script: PpocrScript; reads: Map<PpocrScript, Map<Box, BoxRead>> }> {
  const candidates = DETECTABLE_SCRIPTS.filter((s) =>
    existsSync(path.join(root, "languages", s, "rec.onnx"))
  );
  const sample = sampleBoxes(page.boxes);
  const reads = new Map<PpocrScript, Map<Box, BoxRead>>();
  if (candidates.length < 2 || sample.length === 0) return { script: "latin", reads };
  const scores: ScriptScore[] = [];
  for (const script of candidates) {
    const read = new Map<Box, BoxRead>();
    let sum = 0;
    for (const box of sample) {
      const result = await recognizeBox(root, page.original, box, script);
      read.set(box, result);
      sum += result?.confidence ?? 0;
    }
    reads.set(script, read);
    scores.push({ script, score: sum / sample.length });
  }
  return { script: pickScript(scores), reads };
}

/** OCR one image (PNG/JPEG/… bytes). Throws when the bundled models are missing. */
export async function ppocrImage(
  bytes: Buffer,
  options: { languages?: readonly string[] } = {}
): Promise<PpocrResult> {
  const root = ppocrModelDir();
  if (!root) throw new Error("PP-OCRv5 models are not installed (runtime/models/ppocr-v5)");
  const page = await detectPage(root, bytes);
  const hinted = (options.languages ?? []).length > 0;
  const detected = hinted ? null : await detectScript(root, page);
  const script = detected?.script ?? scriptForLanguages(options.languages);
  const sampled = detected?.reads.get(script);
  const lines: PpocrResult["lines"] = [];
  for (const box of page.boxes) {
    const read = sampled?.has(box)
      ? sampled.get(box)
      : await recognizeBox(root, page.original, box, script);
    if (read) lines.push({ ...read, box });
  }

  // Reading order: rows by vertical overlap, left to right within a row.
  lines.sort((a, b) => a.box.y - b.box.y);
  const rows: Array<typeof lines> = [];
  for (const line of lines) {
    const center = line.box.y + line.box.h / 2;
    const row = rows.find(
      (r) =>
        Math.abs(r[0]!.box.y + r[0]!.box.h / 2 - center) < Math.min(r[0]!.box.h, line.box.h) / 2
    );
    if (row) row.push(line);
    else rows.push([line]);
  }
  const text = rows
    .map((row) =>
      row
        .sort((a, b) => a.box.x - b.box.x)
        .map((l) => l.text)
        .join(" ")
    )
    .join("\n");
  const confidence = lines.length
    ? lines.reduce((sum, l) => sum + l.confidence, 0) / lines.length
    : 0;
  return { text, lines, confidence, script };
}
