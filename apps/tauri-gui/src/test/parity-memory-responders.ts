/** Scripted memory, doc-sync, index, sandbox and composer responders for the parity boot. */

import {
  PARITY_COMPOSER_COMMANDS,
  PARITY_THINKING_VARIANTS
} from "./fixtures/composer-commands.js";
import type { ParityScripted } from "./parity-session-responders.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Invented memories of a demo project: every date group, category and row note at least once. */
function parityMemories() {
  const now = Date.now();
  const memory = (id: string, category: string, topic: string, content: string, age: number) => ({
    id,
    category,
    topic,
    content,
    tags: [] as string[],
    confidence: 0.95,
    createdAt: now - age
  });
  const memories = [
    {
      ...memory(
        "m1",
        "fact",
        "Metal threadgroup limits",
        "Apple's feature table lists 32 KB of threadgroup memory for the M4 family. The denoiser keeps its tile buffer below that, so a tile of 32 by 32 pixels with four float channels still fits next to the sample counters and the variance estimate.",
        2 * HOUR
      ),
      tags: ["metal", "denoiser"],
      fromOutsideContent: true
    },
    memory(
      "m2",
      "preference",
      "Fix errors without stopping",
      "Keep working when a build fails: fix the error first, then report what was wrong.",
      3 * HOUR
    ),
    {
      ...memory(
        "m3",
        "decision",
        "Native app instead of WebGPU",
        "The ray tracer becomes a native macOS app with Metal. The WebGPU demo stays in the repository as a reference, but gets no new features.",
        DAY + 2 * HOUR
      ),
      tags: ["architecture"]
    },
    {
      ...memory(
        "m4",
        "context",
        "Release planned for spring",
        "The first public build is planned for spring; the scene editor is not part of it.",
        4 * DAY
      ),
      confidence: 0.7
    },
    {
      ...memory(
        "m5",
        "project-structure",
        "project-structure-summary",
        "Renderer.swift owns the frame loop, RayTracing.metal the kernels, and Scenes/ holds one file per demo scene.",
        12 * DAY
      ),
      confidence: 0.7,
      tags: ["compacted"]
    },
    memory(
      "m6",
      "convention",
      "Shader names",
      "Kernels start with rt_, helper functions carry no prefix.",
      13 * DAY
    ),
    {
      ...memory(
        "m7",
        "mistake",
        "Metal toolchain missing",
        "The build fails without the Metal toolchain; install it once with xcodebuild.",
        20 * DAY
      ),
      confidence: 0.5
    }
  ];
  return { memories, total: memories.length };
}

export function registerMemoryResponders(scripted: ParityScripted): void {
  scripted.respondOk("listMemories", parityMemories);
  scripted.respondOk("saveMemory", () => ({ success: true }));
  scripted.respondOk("deleteMemory", () => ({ success: true }));
  scripted.respondOk("createMemory", () => ({ success: true }));
  scripted.respondOk("clearMemories", () => ({ cleared: 3 }));
  scripted.respondOk("getDocSyncEnabled", () => ({ enabled: true }));
  scripted.respondOk("setDocSyncEnabled", () => ({ success: true }));
  scripted.respondOk("getDocSyncStatus", () => ({
    enabled: true,
    state: "ready",
    detected: [
      { tech: "swift", version: "6.2" },
      { tech: "metal", version: "4" }
    ],
    synced: [{ tech: "swift", version: "6.2", pages: 128 }],
    errorMessage: null
  }));
  scripted.respondOk("syncDocSync", () => ({ success: true }));
  /* Index pane: search is off in the parity settings (`projectKnowledgeEnabled`). */
  scripted.respondOk("getProjectKnowledgeStatus", () => ({
    available: false,
    enabled: false,
    fileCount: 0,
    chunkCount: 0,
    lastIndexedAt: null,
    lastError: null,
    sources: [],
    other: null
  }));
  scripted.respondOk("getOsSandboxStatus", () => ({
    platform: "linux",
    helper: "bwrap",
    helperPath: "/usr/bin/bwrap",
    mode: "require",
    required: true,
    ready: true,
    canSetUp: false,
    checkedAt: 0
  }));
  scripted.respondOk("refreshWorkspaceSummary", () => ({
    summary:
      "Metal raytracer with a SwiftUI shell, MTKView renderer, and GPU path tracing in RayTracing.metal. 10 files on disk.",
    workspaceRoot: "/Users/dev/Developer/raytracing"
  }));
  scripted.respondOk("listComposerCommands", () => ({ commands: PARITY_COMPOSER_COMMANDS }));
  scripted.respondOk("getThinkingVariants", () => PARITY_THINKING_VARIANTS);
  scripted.respondOk("listLspServers", () => ({ servers: [] }));
}
