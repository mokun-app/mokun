/**
 * The apps section's data: the runtime's connector catalog and the servers already
 * added. Connect is Customize's own one-click add (`addMcpServerGlobal`,
 * `waitForAttach: false` so the provider sign-in opens in the browser); the
 * list is read again after it and whenever the window regains focus, which is
 * when a finished sign-in shows up as Connected. A server outside the catalog
 * is added from its pasted config, saved for all chats like a connector.
 */

import { useCallback, useEffect, useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { customServerNames, isConnectorInstalled } from "../mcp/mcp-connector-install.js";
import {
  validateServerJson,
  type McpActions,
  type McpConnectorEntry,
  type McpServerEntry
} from "../mcp/mcp-model.js";
import { uiText } from "../../i18n/ui-text.js";

export interface OnboardingConnectors {
  connectors: McpConnectorEntry[];
  servers: McpServerEntry[];
  loading: boolean;
  /** The catalog could not be loaded: nothing to show. */
  error: string | null;
  /** One Connect failed: the grid stays, the reason sits above it. */
  connectError: string | null;
  connectingId: string | null;
  connect: (connector: McpConnectorEntry) => void;
  /** Adds the pasted config; resolves to the reason it was not added, or null. */
  addCustom: (json: string) => Promise<string | null>;
}

export function useOnboardingConnectors(
  actions: McpActions,
  onConnected: (titles: string[]) => void
): OnboardingConnectors {
  const [connectors, setConnectors] = useState<McpConnectorEntry[]>([]);
  const [servers, setServers] = useState<McpServerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [nextServers, nextConnectors] = await Promise.all([
        actions.list(),
        actions.connectors()
      ]);
      setServers(nextServers);
      setConnectors(nextConnectors);
      setError(null);
      onConnected(
        nextConnectors
          .filter((connector) => isConnectorInstalled(connector, nextServers))
          .map((connector) => connector.title)
          .concat(customServerNames(nextServers, nextConnectors))
      );
    } catch {
      setError(uiText("onboarding.connect.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [actions, onConnected]);

  useEffect(() => {
    void refresh();
    const onFocus = (): void => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const connect = useCallback(
    (connector: McpConnectorEntry): void => {
      setConnectingId(connector.id);
      setConnectError(null);
      void actions
        .addJson(connector.json, "global", { waitForAttach: false })
        .then(() => refresh())
        .catch((err: unknown) => setConnectError(unknownErrorMessage(err)))
        .finally(() => setConnectingId(null));
    },
    [actions, refresh]
  );

  const addCustom = useCallback(
    async (json: string): Promise<string | null> => {
      const problem = validateServerJson(json);
      if (problem) return problem;
      try {
        if (!(await actions.addJson(json, "global"))) return uiText("mcp.view.rejected");
      } catch {
        return uiText("mcp.view.addFailed");
      }
      await refresh();
      return null;
    },
    [actions, refresh]
  );

  return { connectors, servers, loading, error, connectError, connectingId, connect, addCustom };
}
