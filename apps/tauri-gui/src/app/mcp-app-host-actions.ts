/**
 * MCP App host actions for the chat pane (`features/chat/mcp-app-host.ts`):
 * the two runtime IPC methods (envelope = the displayed chat, `executeRaw`)
 * plus the native page staging and the http(s)-only opener.
 */
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import type { McpAppHostActions, McpAppToolReply } from "../features/chat/mcp-app-host.js";
import {
  openExternalUrl,
  releaseMcpAppView,
  stageMcpAppView
} from "../infrastructure/tauri/desktop-bridge.js";
import { uiText } from "../i18n/ui-text.js";

type RawExecutor = Pick<ChatStore, "executeRaw">;

function failure(result: unknown, fallback: string): string {
  return isRecord(result) && typeof result.error === "string" ? result.error : fallback;
}

export function createMcpAppHostActions(chatStore: RawExecutor): McpAppHostActions {
  return {
    getView: async (toolCallId, theme) => {
      const outcome = await chatStore.executeRaw("getMcpAppView", { toolCallId, theme });
      if (outcome.kind !== "ok") return { ok: false, error: outcome.message };
      const result = outcome.result;
      if (isRecord(result) && result.success === true && typeof result.html === "string") {
        return { ok: true, html: result.html, prefersBorder: result.prefersBorder !== false };
      }
      return { ok: false, error: failure(result, uiText("app.errors.viewNotLoaded")) };
    },
    callTool: async (toolCallId, name, args): Promise<McpAppToolReply> => {
      const outcome = await chatStore.executeRaw("callMcpAppTool", {
        toolCallId,
        name,
        arguments: args
      });
      if (outcome.kind !== "ok") return { error: { message: outcome.message } };
      const result = outcome.result;
      if (isRecord(result) && result.success === true) return { result: result.result };
      return { error: { message: failure(result, uiText("app.errors.toolCallRefused")) } };
    },
    stageView: (html) => stageMcpAppView(html),
    releaseView: (url) => {
      void releaseMcpAppView(url).catch(() => undefined);
    },
    openExternal: (url) => {
      void openExternalUrl(url).catch(() => undefined);
    }
  };
}
