/** Runtime `folderIndexProgress` wire scalar while a folder is being prepared (Phase 10 fixtures). */
export const INDEXING_WIRE = {
  stage: "extracting",
  stages: {
    scanning: { done: 1200, total: 1200 },
    extracting: { done: 300, total: 1200 },
    ocr: { done: 180, total: 180 },
    embedding: { done: 290, total: 1200 }
  },
  currentFile: "Rechnungen/2025-03.pdf",
  searchableFiles: 290,
  totalFiles: 1200,
  etaSeconds: 1265,
  reason: { kind: "ocr", files: 37, pages: 180, secPerPage: 0.4 },
  errors: { count: 1, first: ["archiv/alt.xls: legacy format"] },
  skipped: { cloudOnlyFiles: 0, cloudOnlyBytes: 0, limitReached: false, maxFiles: 5000 },
  durationsMs: { scanning: 2100, extracting: 61000, ocr: 72000, embedding: 30500 },
  startedAt: 1,
  updatedAt: 2
};

/** Runtime `getFolderIndexPlan` result for an invented folder with some cloud-only files. */
export const FOLDER_INDEX_PLAN_WIRE = {
  path: "/Users/me/Kunden",
  files: 1638,
  sizeBytes: 2_400_000_000,
  truncated: false,
  maxFiles: 5000,
  cloudOnlyFiles: 212,
  cloudOnlyBytes: 4_200_000_000,
  cloudFolder: true,
  estimatedSeconds: 1500,
  estimatedIndexBytes: 180_000_000,
  alreadyIndexedFiles: 0
};

/** Runtime `getProjectKnowledgeStatus` result with the storage and pause fields. */
export const KNOWLEDGE_STATUS_WIRE = {
  available: true,
  enabled: true,
  fileCount: 1638,
  chunkCount: 9000,
  lastIndexedAt: 1_700_000_000_000,
  lastError: null,
  sources: [],
  other: null,
  storageBytes: 412_000_000,
  embeddedChunkCount: 4500,
  embeddingsEnabled: true,
  paused: false
};
