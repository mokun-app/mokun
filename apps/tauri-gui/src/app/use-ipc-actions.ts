/**
 * IPC action adapters for the utility views (memory, skills, providers, MCP).
 * Each object adapts `executeRaw` envelopes to the view action contract —
 * the canonical runtime owners keep the behavior. Extracted from `App.tsx`.
 */

import { useMemo } from "react";
import type { RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import type { MemoryActions } from "../features/memory/MemoryView.js";
import { memoryActionsFor } from "./memory-ipc-actions.js";
import { readSkillEntry, type SkillEntry } from "../features/skills/SkillsView.js";
import {
  readSkillFileContent,
  readSkillFileNodes,
  type SkillFileContent,
  type SkillFileNode
} from "../features/skills/skill-files-model.js";
import type { ProviderActions } from "../features/providers/provider-actions.js";
import { providerActionsFor } from "./provider-ipc-actions.js";
import { readMcpConnector, readMcpServer, type McpActions } from "../features/mcp/McpView.js";
import { readMcpProbeSummary } from "../features/mcp/mcp-model.js";
import {
  readRegistrySearchResult,
  readRegistrySkillDetail,
  type RegistryInstallResult,
  type RegistrySkillDetail,
  type RegistrySkillSummary,
  type SkillInstallReviewFinding
} from "../features/skills/SkillRegistryBrowse.js";
import { outcomeFailureMessage } from "../application/command-outcome.js";
import { uiText } from "../i18n/ui-text.js";

export interface UtilityActions {
  memoryActions: MemoryActions;
  skillsActions: {
    list: () => Promise<SkillEntry[]>;
    setEnabled: (id: string, enabled: boolean) => Promise<boolean>;
    deleteSkill: (id: string) => Promise<boolean>;
    listFiles: (id: string) => Promise<SkillFileNode[]>;
    readFile: (id: string, relativePath: string) => Promise<SkillFileContent | null>;
    /** Claude plugins from a GitHub URL (`previewClaudePlugin` … `uninstallMokunPlugin`). */
    pluginCall: (method: string, params?: unknown) => Promise<unknown>;
    registry: {
      search: (params: { query?: string; page?: number }) => Promise<{
        skills: RegistrySkillSummary[];
        pagination: {
          currentPage: number;
          pageSize: number;
          totalPages: number;
          totalCount: number;
        };
      }>;
      getDetail: (params: {
        namespace: string;
        slug: string;
      }) => Promise<RegistrySkillDetail | null>;
      install: (params: {
        namespace: string;
        slug: string;
        scope: "global" | "project";
        acknowledgedRisks: boolean;
      }) => Promise<RegistryInstallResult>;
    };
  };
  providersActions: ProviderActions;
  mcpActions: McpActions;
}

export function useIpcActions(chatStore: RuntimePort): UtilityActions {
  const memoryActions = useMemo(() => memoryActionsFor(chatStore), [chatStore]);

  const skillsActions = useMemo(
    () => ({
      list: async () => {
        const outcome = await chatStore.executeRaw("listSkills", undefined);
        if (
          outcome.kind !== "ok" ||
          !isRecord(outcome.result) ||
          !Array.isArray(outcome.result.skills)
        ) {
          throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.loadSkills")));
        }
        return outcome.result.skills
          .map((entry) => readSkillEntry(entry))
          .filter((entry) => entry !== null);
      },
      setEnabled: async (id: string, enabled: boolean) =>
        chatStore.execute("setSkillEnabled", { id, enabled, scope: "project" }),
      deleteSkill: async (id: string) => {
        const outcome = await chatStore.executeRaw("deleteSkill", { id });
        return (
          outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false)
        );
      },
      listFiles: async (id: string) => {
        const outcome = await chatStore.executeRaw("listSkillFiles", { id });
        if (outcome.kind !== "ok" || !isRecord(outcome.result)) {
          throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.listSkillFiles")));
        }
        return readSkillFileNodes(outcome.result.files);
      },
      readFile: async (id: string, relativePath: string) => {
        const outcome = await chatStore.executeRaw("readSkillFile", { id, relativePath });
        if (outcome.kind !== "ok") {
          throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.readSkillFile")));
        }
        return readSkillFileContent(outcome.result);
      },
      pluginCall: async (method: string, params?: unknown) => {
        const outcome = await chatStore.executeRaw(method, params);
        if (outcome.kind !== "ok") {
          throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.requestFailed")));
        }
        return outcome.result;
      },
      registry: {
        search: async (params: { query?: string; page?: number }) => {
          const outcome = await chatStore.executeRaw("searchSkillRegistry", params);
          if (outcome.kind !== "ok" || !isRecord(outcome.result)) {
            throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.search")));
          }
          return readRegistrySearchResult(outcome.result);
        },
        getDetail: async ({ namespace, slug }: { namespace: string; slug: string }) => {
          const outcome = await chatStore.executeRaw("getRegistrySkill", { namespace, slug });
          if (outcome.kind !== "ok" || !isRecord(outcome.result)) return null;
          return readRegistrySkillDetail(outcome.result.skill);
        },
        install: async ({
          namespace,
          slug,
          scope,
          acknowledgedRisks
        }: {
          namespace: string;
          slug: string;
          scope: "global" | "project";
          acknowledgedRisks: boolean;
        }) => {
          const outcome = await chatStore.executeRaw("installFromRegistry", {
            namespace,
            slug,
            scope,
            acknowledgedRisks
          });
          const result = outcome.kind === "ok" ? outcome.result : null;
          if (!isRecord(result)) {
            return {
              success: false,
              error: outcome.kind === "ok" ? uiText("app.errors.noResponse") : outcome.message
            };
          }
          const review = isRecord(result.review) ? result.review : null;
          const mappedReview = review
            ? {
                findings: (Array.isArray(review.findings) ? review.findings : []).map(
                  (finding: unknown): SkillInstallReviewFinding => {
                    const entry = (finding ?? {}) as Record<string, unknown>;
                    const severity: SkillInstallReviewFinding["severity"] =
                      entry.severity === "danger" || entry.severity === "warning"
                        ? entry.severity
                        : "info";
                    return {
                      severity,
                      code: typeof entry.code === "string" ? entry.code : "",
                      message: typeof entry.message === "string" ? entry.message : "",
                      ...(typeof entry.path === "string" ? { path: entry.path } : {})
                    };
                  }
                ),
                hasScripts: review.hasScripts === true,
                hasDangerousPatterns: review.hasDangerousPatterns === true,
                fileCount: typeof review.fileCount === "number" ? review.fileCount : 0
              }
            : null;
          return {
            success: result.success === true,
            ...(typeof result.skillId === "string" ? { skillId: result.skillId } : {}),
            ...(typeof result.skillName === "string" ? { skillName: result.skillName } : {}),
            ...(mappedReview ? { review: mappedReview } : {}),
            ...(typeof result.error === "string" ? { error: result.error } : {})
          };
        }
      }
    }),
    [chatStore]
  );

  const providersActions = useMemo(() => providerActionsFor(chatStore), [chatStore]);

  const mcpActions = useMemo<McpActions>(
    () => ({
      list: async () => {
        const outcome = await chatStore.executeRaw("listMcpServers", undefined);
        if (
          outcome.kind !== "ok" ||
          !isRecord(outcome.result) ||
          !Array.isArray(outcome.result.servers)
        ) {
          throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.loadMcpServers")));
        }
        return outcome.result.servers
          .map((entry) => readMcpServer(entry))
          .filter((entry) => entry !== null);
      },
      toggle: async (name: string, enabled: boolean, scope: "global" | "project") =>
        chatStore.execute("toggleMcpServer", { name, enabled, scope }),
      reconnect: async (name: string) => {
        const outcome = await chatStore.executeRaw("reconnectMcpServer", { name });
        return outcome.kind === "ok" && isRecord(outcome.result)
          ? outcome.result.success === true
          : false;
      },
      update: async (name: string, json: string, scope?: string) => {
        const outcome = await chatStore.executeRaw("updateMcpServer", {
          name,
          json,
          ...(scope ? { scope } : {})
        });
        return (
          outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false)
        );
      },
      setDisabledTools: async (name: string, disabledTools: string[]) => {
        const outcome = await chatStore.executeRaw("setMcpDisabledTools", { name, disabledTools });
        return (
          outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false)
        );
      },
      addJson: async (
        json: string,
        scope: "global" | "project",
        options?: { waitForAttach?: boolean }
      ) =>
        scope === "global"
          ? chatStore.execute("addMcpServerGlobal", {
              json,
              ...(options?.waitForAttach === false ? { waitForAttach: false } : {})
            })
          : chatStore.execute("addMcpServer", { json, waitForAttach: false }),
      remove: async (name: string) => chatStore.execute("removeMcpServer", { name }),
      probe: async (json: string) => {
        const outcome = await chatStore.executeRaw("probeMcpServer", { json });
        const summary =
          outcome.kind === "ok" && isRecord(outcome.result)
            ? readMcpProbeSummary(outcome.result.summary)
            : null;
        if (!summary) {
          throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.testServer")));
        }
        return summary;
      },
      connectors: async () => {
        const outcome = await chatStore.executeRaw("listMcpConnectorCatalog", undefined);
        if (
          outcome.kind !== "ok" ||
          !isRecord(outcome.result) ||
          !Array.isArray(outcome.result.connectors)
        ) {
          throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.loadConnectors")));
        }
        return outcome.result.connectors
          .map((entry) => readMcpConnector(entry))
          .filter((entry) => entry !== null);
      }
    }),
    [chatStore]
  );

  // One object per store: views key effects and memos on it, and the app re-renders per frame.
  return useMemo(
    () => ({ memoryActions, skillsActions, providersActions, mcpActions }),
    [memoryActions, skillsActions, providersActions, mcpActions]
  );
}
