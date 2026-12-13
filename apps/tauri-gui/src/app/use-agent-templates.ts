/**
 * The Agents page's template gallery and its connector hints: the runtime's
 * `listAgentTemplates` in the UI language (loaded once the page is on screen
 * and the runtime is connected) and, for the connectors those templates name,
 * whether the MCP catalog already has them connected. Both are the runtime's
 * facts; nothing here decides what a template is.
 */

import { useEffect, useState } from "react";
import type { AgentsApi } from "../application/agents-api.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ConnectorState } from "../domain/agent-templates.js";
import type { AgentTemplateView } from "../domain/agent-templates-wire.js";
import { isRecord } from "../domain/is-record.js";
import { isConnectorInstalled } from "../features/mcp/mcp-connector-install.js";
import { readMcpConnector, readMcpServer } from "../features/mcp/mcp-model.js";
import { activeUiLocale } from "../i18n/ui-text.js";

export interface AgentTemplates {
  /** null until the first answer; an unreachable catalog reads empty and is asked again. */
  list: AgentTemplateView[] | null;
  connectors: ReadonlyMap<string, ConnectorState>;
}

const NO_CONNECTORS: ReadonlyMap<string, ConnectorState> = new Map();

async function loadConnectorStates(chatStore: ChatStore): Promise<Map<string, ConnectorState>> {
  const [catalog, listed] = await Promise.all([
    chatStore.executeRaw("listMcpConnectorCatalog", undefined),
    chatStore.executeRaw("listMcpServers", undefined)
  ]);
  const entries =
    catalog.kind === "ok" && isRecord(catalog.result) && Array.isArray(catalog.result.connectors)
      ? catalog.result.connectors.map(readMcpConnector)
      : [];
  const servers =
    listed.kind === "ok" && isRecord(listed.result) && Array.isArray(listed.result.servers)
      ? listed.result.servers.map(readMcpServer)
      : [];
  const live = servers.filter((server) => server !== null);
  const states = new Map<string, ConnectorState>();
  for (const entry of entries) {
    if (entry) {
      states.set(entry.id, {
        title: entry.title,
        connected: isConnectorInstalled(entry, live)
      });
    }
  }
  return states;
}

export function useAgentTemplates(
  api: AgentsApi,
  chatStore: ChatStore,
  active: boolean,
  ready: boolean,
  statusValue: unknown
): AgentTemplates {
  // `loaded` is the locale `list` was fetched in; null while nothing was (or the last ask failed).
  const [catalog, setCatalog] = useState<{
    list: AgentTemplateView[] | null;
    loaded: string | null;
  }>({ list: null, loaded: null });
  const [connectors, setConnectors] = useState(NO_CONNECTORS);
  const { list, loaded } = catalog;

  // A failed ask is asked again when the agent status moves or the page is opened again.
  const retryOn = loaded === null ? statusValue : null;
  useEffect(() => {
    if (!active || !ready || loaded === activeUiLocale) return;
    let stale = false;
    void api
      .templates(activeUiLocale)
      .catch(() => ({ ok: false as const, error: "" }))
      .then((result) => {
        if (stale) return;
        setCatalog((prev) =>
          result.ok
            ? { list: result.value, loaded: activeUiLocale }
            : { list: prev.list ?? [], loaded: null }
        );
      });
    return () => {
      stale = true;
    };
  }, [api, active, ready, loaded, retryOn]);

  // Reload with the agent status: connecting a server moves it.
  useEffect(() => {
    if (!active || !ready || !list?.some((template) => template.connectors.length > 0)) return;
    let stale = false;
    void loadConnectorStates(chatStore)
      .then((states) => {
        if (!stale) setConnectors(states);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [chatStore, active, ready, list, statusValue]);

  return { list, connectors };
}
