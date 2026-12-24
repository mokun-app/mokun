import { AGENT_PARAM_LIMITS } from "./agent-param-limits.js";
import { IMPORT_PARAM_LIMITS } from "./import-param-limits.js";
import { MAX_PREVIEW_IMAGES } from "./document-preview.js";
import { PROVIDER_REGISTRY } from "../provider/provider-types.js";
import { isCustomProviderId } from "../settings/global-provider-settings.js";
import {
  WORKSPACE_FILE_OPERATION_KINDS,
  type WorkspaceFileOperationKind
} from "../tools/workspace/workspace-user-write.js";

type Input = Record<string, unknown>;

function nonEmpty(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Rules a per-key shape cannot say: a relation between keys, a bound, or a
 * lookup. They run after the shape passed, so every key they read has its
 * declared type when present.
 */
export const IPC_PARAM_REFINEMENTS: Readonly<
  Record<string, (method: string, input: Input) => void>
> = {
  ...AGENT_PARAM_LIMITS,
  ...IMPORT_PARAM_LIMITS,
  setModel: (method, input) => {
    // The provider becomes the app-wide default, so an id outside the catalog
    // (or a custom slot) would persist a provider no gateway can build.
    const { provider } = input;
    if (provider === undefined || provider === "") return;
    const known =
      typeof provider === "string" &&
      (Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, provider.trim()) ||
        isCustomProviderId(provider));
    if (!known) throw new Error(`${method} provider is not a known provider`);
  },
  sendMessage: (method, input) => {
    // Idempotency key: an id the ledger cannot compare would silently send twice.
    const id = input.clientMessageId;
    if (id !== undefined && (!nonEmpty(id) || (id as string).length > 128)) {
      throw new Error(`${method} clientMessageId must be a non-empty string (≤128 chars)`);
    }
  },
  attach: attachSource,
  listMemories: (method, input) => {
    const n = input.maxResults;
    if (n !== undefined && (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0)) {
      throw new Error(`${method} maxResults must be a non-negative integer`);
    }
  },
  createMemory: (method, input) => {
    if (!nonEmpty(input.topic) || !nonEmpty(input.content)) {
      throw new Error(`${method} needs a topic and a content`);
    }
  },
  workspaceFileOperation: (method, input) => {
    if (!WORKSPACE_FILE_OPERATION_KINDS.includes(input.op as WorkspaceFileOperationKind)) {
      throw new Error(`${method} op is not supported`);
    }
    if (input.newPath !== undefined && typeof input.newPath !== "string") {
      throw new Error(`${method} newPath must be a string`);
    }
    if (input.op === "rename" && !nonEmpty(input.newPath)) {
      throw new Error(`${method} rename requires newPath`);
    }
  },
  renderDocumentPreview: (method, input) => {
    const { images } = input;
    if (
      images !== undefined &&
      (!Array.isArray(images) ||
        images.length > MAX_PREVIEW_IMAGES ||
        !images.every((n) => Number.isInteger(n) && (n as number) >= 1))
    ) {
      throw new Error(`${method} images must be up to ${MAX_PREVIEW_IMAGES} page numbers`);
    }
  }
};

function attachSource(method: string, input: Input): void {
  if (nonEmpty(input.path) === nonEmpty(input.data)) {
    throw new Error(`${method} requires exactly one of path or data`);
  }
}
