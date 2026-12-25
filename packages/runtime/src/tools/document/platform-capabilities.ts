/** Capability discovery across the helper and the portable engines, cached per process. */

import { existsSync } from "node:fs";

import { runWithToolCallSignal } from "../../utils/tool-call-context.js";
import { resolvePlaywrightChromiumExecutable } from "../browser-verify/ensure-browsers.js";
import { ppocrModelDir } from "./ocr/ppocr.js";
import {
  callHelper,
  helperPath,
  type PlatformCapabilities,
  type PlatformCapability,
  type PlatformSubcommand
} from "./platform-helper.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

let cachedCapabilities: Promise<PlatformCapabilities> | null = null;

export function chromiumAvailable(): boolean {
  const executable = resolvePlaywrightChromiumExecutable();
  return Boolean(executable && existsSync(executable));
}

function unavailable(reason: string): PlatformCapability {
  return { available: false, reason };
}

async function discoverCapabilities(): Promise<PlatformCapabilities> {
  const base: PlatformCapabilities = {
    ocr: unavailable("no OCR engine installed"),
    "rasterize-pdf": unavailable("no PDF rasterizer installed"),
    transcribe: unavailable("no transcription engine on this platform"),
    "decode-image": unavailable("no image decoder on this platform"),
    "iwork-export": unavailable("iWork export needs macOS with Pages/Numbers/Keynote"),
    "pdf-edit": unavailable("PDF editing needs the macOS platform helper"),
    "encode-video": unavailable("H.264 encoding needs the macOS platform helper")
  };
  if (helperPath()) {
    try {
      // The probe is cached for the process: whichever call triggers it, its
      // cancellation must not turn into "no helper" for every later call.
      const reported = await runWithToolCallSignal(undefined, () =>
        callHelper<{ capabilities: Partial<PlatformCapabilities> }>("capabilities", {}, 10_000)
      );
      for (const [key, value] of Object.entries(reported.capabilities ?? {})) {
        if (value && key in base) base[key as PlatformSubcommand] = value;
      }
    } catch (error) {
      console.warn(
        `[platform-services] helper capability probe failed: ${unknownErrorMessage(error)}`
      );
    }
  }
  if (!base["rasterize-pdf"].available && chromiumAvailable()) {
    base["rasterize-pdf"] = { available: true, engine: "chromium-pdfjs" };
  }
  if (!base.transcribe.available) {
    const { whisperAvailable } = await import("../../speech/transcribe-whisper.js");
    if (whisperAvailable()) base.transcribe = { available: true, engine: "whisper" };
  }
  // PP-OCR reads images directly; PDF pages need the rasterizer too.
  if (!base.ocr.available && ppocrModelDir()) {
    base.ocr = { available: true, engine: "ppocr" };
  }
  return base;
}

export function getPlatformCapabilities(): Promise<PlatformCapabilities> {
  cachedCapabilities ??= discoverCapabilities();
  return cachedCapabilities;
}

/** Tests / settings changes: forget the probe. */
export function resetPlatformCapabilities(): void {
  cachedCapabilities = null;
}
