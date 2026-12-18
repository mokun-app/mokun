/**
 * The import flow's ports (`features/import/import-deps.ts`): the runtime
 * calls ride the generic transport, the file picker rides the native command
 * that keeps the picked paths on the Rust side
 * (`infrastructure/tauri/import-bridge.ts`). Pasted text carries no path.
 */

import type { ChatStore } from "../application/chat-store.js";
import {
  readCommitOutcome,
  readImportStatus,
  readPreviewOutcome,
  readUndoOutcome,
  type ImportPreviewOutcome
} from "../domain/import-preview.js";
import { isRecord } from "../domain/is-record.js";
import type {
  ImportContext,
  ImportDeps,
  ImportManageDeps
} from "../features/import/import-deps.js";
import type { ProviderActions } from "../features/providers/provider-actions.js";
import { uiText } from "../i18n/ui-text.js";
import { desktopBridgeAvailable } from "../infrastructure/tauri/desktop-bridge.js";
import { watchImportDrop } from "../infrastructure/tauri/import-drop-bridge.js";
import {
  forgetImportPaths,
  previewImportFromDrop,
  previewImportFromPicker
} from "../infrastructure/tauri/import-bridge.js";

type Outcome = Awaited<ReturnType<ChatStore["executeRaw"]>>;

/** The runtime's result, or its failure as one message. */
function resultOrError(outcome: Outcome): { result: unknown } | { error: string } {
  if (outcome.kind === "ok") return { result: outcome.result };
  return { error: outcome.message };
}

async function currentContext(
  chatStore: ChatStore,
  providers: ProviderActions,
  picked: { provider: string; model: string } | undefined
): Promise<ImportContext> {
  const outcome = await chatStore.executeRaw("getSettings", undefined);
  const settings = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : {};
  const provider =
    picked?.provider ?? (typeof settings.provider === "string" ? settings.provider : "");
  const model =
    picked?.model ?? (typeof settings.defaultModel === "string" ? settings.defaultModel : "");
  const entry = provider
    ? (await providers.list().catch(() => [])).find((e) => e.id === provider)
    : undefined;
  return {
    model:
      provider && model
        ? {
            provider,
            providerName: entry?.name ?? provider,
            model: model.split(/[\\/]/).filter(Boolean).pop() ?? model,
            local: entry?.isLocal === true
          }
        : null,
    chatSpaceMemory: settings.chatSpaceMemoryEnabled === true
  };
}

export function createImportDeps(input: {
  chatStore: ChatStore;
  providers: ProviderActions;
  openUrl: (url: string) => void;
}): ImportDeps {
  const { chatStore } = input;
  const fallback = uiText("importAssistants.paste.readFailed");
  const connectionId = (): string | null => chatStore.getSnapshot().stream.connectionId;
  return {
    previewPaste: async (text, app) => {
      const outcome = resultOrError(
        await chatStore.executeRaw("previewImport", {
          paste: { text, ...(app ? { app } : {}) },
          sort: true
        })
      );
      return "error" in outcome
        ? { kind: "refused", error: outcome.error }
        : readPreviewOutcome(outcome.result, fallback);
    },
    pick: desktopBridgeAvailable()
      ? async (kind, add): Promise<ImportPreviewOutcome> => {
          const connection = connectionId();
          if (!connection) {
            return { kind: "refused", error: uiText("app.errors.notConnectedRuntime") };
          }
          return readPreviewOutcome(await previewImportFromPicker(connection, kind, add), fallback);
        }
      : null,
    drop: desktopBridgeAvailable()
      ? {
          watch: watchImportDrop,
          read: async (add): Promise<ImportPreviewOutcome> => {
            const connection = connectionId();
            if (!connection) {
              return { kind: "refused", error: uiText("app.errors.notConnectedRuntime") };
            }
            const result = await previewImportFromDrop(connection, add);
            return isRecord(result) && result.unsupported === true
              ? { kind: "refused", error: uiText("importAssistants.chooser.dropRejected") }
              : readPreviewOutcome(result, fallback);
          }
        }
      : null,
    commit: async (params) => {
      const outcome = resultOrError(await chatStore.executeRaw("commitImport", params));
      return "error" in outcome
        ? { kind: "refused", error: outcome.error }
        : readCommitOutcome(outcome.result, uiText("importAssistants.review.commitFailed"));
    },
    context: (chosen) => currentContext(chatStore, input.providers, chosen),
    openUrl: input.openUrl,
    forget: () => {
      if (desktopBridgeAvailable()) void forgetImportPaths().catch(() => undefined);
    }
  };
}

export function createImportManageDeps(chatStore: ChatStore): ImportManageDeps {
  return {
    status: async () => {
      const outcome = resultOrError(await chatStore.executeRaw("getImportStatus", undefined));
      if ("error" in outcome) throw new Error(outcome.error);
      return readImportStatus(outcome.result);
    },
    undo: async (batchId) => {
      const outcome = resultOrError(await chatStore.executeRaw("undoImport", { batchId }));
      return "error" in outcome
        ? { success: false, removed: { memories: 0, chats: 0, projects: 0 }, error: outcome.error }
        : readUndoOutcome(outcome.result);
    }
  };
}
