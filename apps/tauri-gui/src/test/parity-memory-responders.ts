/** Scripted memory, doc-sync, index, sandbox and composer responders for the parity boot. */

import {
  PARITY_COMPOSER_COMMANDS,
  PARITY_THINKING_VARIANTS
} from "./fixtures/composer-commands.js";
import type { ParityScripted } from "./parity-session-responders.js";

function parityMemories() {
  return {
    memories: [
      {
        id: "m1",
        topic: "Photon Forge Metal-App",
        content:
          "Es wurde eine native macOS-Metal-App unter PhotonForge mit SwiftUI, MTKView, Renderer.swift und RayTracing.metal angelegt; das Xcode-Projekt ist öffnbar und listet Target und Scheme, aber der Build scheitert derzeit an der fehlenden Metal Toolchain in der Umgebung.",
        tags: ["auto", "episode"],
        confidence: 0.72,
        category: "context",
        createdAt: Date.now() - 12 * 86_400_000
      },
      {
        id: "m2",
        topic: "Native Metal Raytracing-App",
        content:
          "Am 2026-08-29 wurde für das Raytracing-Projekt entschieden, eine native macOS-App mit Metal statt einer reinen Website oder WebGPU-Demo zu bauen. Eine eigenständige WebGPU-Raytracing-Demo in index.html wurde erstellt und Syntax- sowie Initialisierungsfehler wurden behoben, aber die Browser-Testumgebung stellte keinen WebGPU-Adapter bereit; als nächster technischer Ausbauschritt bleibt daher eine native Metal-Anwendung für Apples Hardware-Raytracing, die performant auf einem Apple M4 Pro mit 64 GB Unified Memory läuft.",
        tags: ["consolidated"],
        confidence: 0.7,
        category: "decision",
        createdAt: Date.now() - 12 * 86_400_000
      },
      {
        id: "m3",
        topic: "Nicht bei Fehlern stoppen",
        content:
          "The user explicitly corrected the assistant to continue working and fix errors immediately instead of stopping after discovering them.",
        tags: ["auto"],
        confidence: 0.68,
        category: "fact",
        createdAt: Date.now() - 12 * 86_400_000
      },
      {
        /* Swift 12-memory: fourth record (2 context / 1 decision / 1 fact). */
        id: "m4",
        topic: "Photon Forge Raytracer",
        content:
          "Für das Projekt raytracing wurde eine eigenständige, responsive Canvas-Raytracing-Demo namens Photon Forge mit mehreren animierten Objekten, Szenen- und Qualitäts-Presets sowie M4-Pro-Performance-HUD erstellt und in index.html umgesetzt; Plan.MD dokumentiert den MVP-Status und nächste Ausbaustufen.",
        tags: ["auto", "episode"],
        confidence: 0.7,
        category: "context",
        createdAt: Date.now() - 12 * 86_400_000
      }
    ],
    total: 4
  };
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
