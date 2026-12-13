/**
 * IPC adapters for the provider views (Providers pane, first-run onboarding):
 * each action maps an `executeRaw` envelope to the view's action contract.
 */

import type { RuntimePort } from "../application/project-port.js";
import {
  createLocalCatalogRefreshGate,
  type LocalCatalogRefreshGate
} from "../application/local-catalog-refresh.js";
import { isRecord } from "../domain/is-record.js";
import { readLocalServers } from "../features/providers/local-servers.js";
import {
  readProviderEntry,
  type ProviderActions,
  type ProviderTestResult
} from "../features/providers/provider-actions.js";
import { outcomeFailureMessage } from "../application/command-outcome.js";
import { uiText } from "../i18n/ui-text.js";
import { chatgptPlanActionsFor } from "./chatgpt-plan-ipc-actions.js";

function readSwitchedTo(value: unknown): { provider: string; model: string } | null {
  return isRecord(value) && typeof value.provider === "string" && typeof value.model === "string"
    ? { provider: value.provider, model: value.model }
    : null;
}

const refreshGates = new WeakMap<RuntimePort, LocalCatalogRefreshGate>();

export function providerActionsFor(chatStore: RuntimePort): ProviderActions {
  const gate = refreshGates.get(chatStore) ?? createLocalCatalogRefreshGate();
  refreshGates.set(chatStore, gate);
  const actions: ProviderActions = {
    list: async () => {
      const outcome = await chatStore.executeRaw("listProviders", undefined);
      if (
        outcome.kind !== "ok" ||
        !isRecord(outcome.result) ||
        !Array.isArray(outcome.result.providers)
      ) {
        throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.loadProviders")));
      }
      return outcome.result.providers
        .map((entry) => readProviderEntry(entry))
        .filter((entry) => entry !== null);
    },
    test: async (provider?: string) => {
      const outcome = await chatStore.executeRaw(
        "testConnection",
        provider ? { provider } : undefined
      );
      const result = outcome.kind === "ok" ? outcome.result : null;
      const tested: ProviderTestResult = !isRecord(result)
        ? {
            success: false,
            error: outcome.kind === "ok" ? uiText("app.errors.noResponse") : outcome.message
          }
        : {
            success: result.success === true,
            ...(Array.isArray(result.models)
              ? {
                  models: result.models.filter(
                    (entry): entry is string => typeof entry === "string"
                  )
                }
              : {}),
            ...(typeof result.error === "string" ? { error: result.error } : {})
          };
      return tested;
    },
    getModels: async (provider?: string) => {
      const outcome = await chatStore.executeRaw("getModels", provider ? { provider } : undefined);
      const result = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
      return {
        models:
          result && Array.isArray(result.models)
            ? result.models.filter((entry): entry is string => typeof entry === "string")
            : [],
        ...(result && typeof result.error === "string"
          ? { error: result.error }
          : outcome.kind !== "ok"
            ? { error: outcome.message }
            : {})
      };
    },
    discoverLocalServers: async () => {
      const outcome = await chatStore.executeRaw("discoverLocalServers", undefined);
      if (outcome.kind !== "ok") throw new Error(outcome.message);
      return readLocalServers(outcome.result);
    },
    chatgptPlan: chatgptPlanActionsFor(chatStore),
    removeProvider: async (provider) => {
      const outcome = await chatStore.executeRaw("removeProvider", { provider });
      if (outcome.kind !== "ok" || !isRecord(outcome.result) || outcome.result.ok !== true) {
        throw new Error(outcome.kind === "ok" ? uiText("app.errors.noResponse") : outcome.message);
      }
      return { switchedTo: readSwitchedTo(outcome.result.switchedTo) };
    },
    chooseModel: async (model, provider) => {
      const outcome = await chatStore.executeRaw("setModel", { model, provider });
      return outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true;
    }
  };
  // The runtime's status broadcast carries the answer back into the row.
  actions.revalidateLocal = (rows) => {
    void actions
      .list()
      .then((entries) => {
        const local = new Set(entries.filter((entry) => entry.isLocal).map((entry) => entry.id));
        for (const id of gate.due(rows, (provider) => local.has(provider))) {
          void actions.getModels(id).catch(() => {});
        }
      })
      .catch(() => {});
  };
  return actions;
}
