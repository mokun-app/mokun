import path from "node:path";

import type { AppSettings } from "../settings/app-settings.js";
import type {
  ProjectKnowledgeRerankerConfig,
  ProjectKnowledgeRetrievalConfig
} from "./project-knowledge-types.js";

/**
 * Files per reconcile pass of the shared chat index (chat folders may hold
 * thousands); code mode keeps the index's smaller default. The folder plan
 * applies the same cap.
 * @provenance cap
 */
export const CHAT_KNOWLEDGE_MAX_FILES = 5_000;

/** Where the index keeps extracted documents, so a folder of PDFs is read (and OCR'd) once. */
export function knowledgeDocumentCacheDir(configDir: string): string {
  return path.join(configDir, "document-cache");
}

/** The on-device search models run (the master switch in Settings › Memory & search, and the knowledge switch). */
function onDeviceModelsOn(settings: AppSettings, knowledgeWanted: boolean): boolean {
  return knowledgeWanted && settings.semanticMemoryEnabled !== false;
}

/** The bundled reranker for searches of a project with these settings (`null`: none; folder searches still rerank by default). */
export function projectRerankerOf(settings: AppSettings): ProjectKnowledgeRerankerConfig | null {
  const on = onDeviceModelsOn(settings, settings.projectKnowledgeEnabled !== false);
  return on && settings.projectRerankerEnabled ? { kind: "local" } : null;
}

export interface ProjectKnowledgeConfigOptions {
  /**
   * Chat: the index is shared by projects whose switches differ, so the
   * reranker is chosen per search (`projectRerankerOf`), not configured here.
   */
  perSearchReranker?: boolean;
  /** Some project wants knowledge search; defaults to this process root's own switch. */
  knowledgeWanted?: boolean;
}

export function buildProjectKnowledgeConfig(
  settings: AppSettings,
  options: ProjectKnowledgeConfigOptions = {}
): ProjectKnowledgeRetrievalConfig {
  // One master switch for the on-device search models (Settings › Memory & search):
  // off means neither EmbeddingGemma nor the reranker is ever loaded, so the
  // project reranker switch has no effect without it.
  const onDeviceModels = onDeviceModelsOn(
    settings,
    options.knowledgeWanted ?? settings.projectKnowledgeEnabled !== false
  );
  return {
    embeddingsEnabled: onDeviceModels,
    // Folder-scoped searches rerank with the bundled model by default.
    folderRerank: onDeviceModels,
    // The project switch extends the bundled Qwen3-Reranker to every search.
    ...(onDeviceModels && settings.projectRerankerEnabled && !options.perSearchReranker
      ? { reranker: { kind: "local" as const } }
      : {})
  };
}
