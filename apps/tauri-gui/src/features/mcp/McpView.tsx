/**
 * MCP server management — layout replica of `MCPView.swift`: a summary row
 * (enabled/total counts + "Add Server" primary button), the hint line, a
 * collapsible JSON add panel, the server list with scope section headers and
 * iOS-style toggles, and the connector catalog inline below. Credentials for
 * remote servers stay in the runtime's OAuth/connector owners — this view
 * never collects secrets.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { Icon } from "../../ui/icons/Icon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { McpConnectorGrid } from "./McpConnectorGrid.js";
import { McpServerEditorPanel } from "./McpServerEditorPanel.js";
import { McpPaneAddPanel } from "./McpAddPanel.js";
import { McpServerList } from "./McpServerRows.js";
import { McpProjectList } from "./McpProjectList.js";
import {
  editableServerJson,
  mcpProjectState,
  withProjectSwitch,
  type McpActions,
  type McpConnectorEntry,
  type McpServerEntry
} from "./mcp-model.js";
import { McpTrustBanner } from "./McpTrustBanner.js";
import { useMcpProbe } from "./use-mcp-probe.js";
import { useMcpBundle } from "./use-mcp-bundle.js";
import type { McpBundleActions } from "./mcp-bundle-model.js";

export {
  editableServerJson,
  readMcpConnector,
  readMcpServer,
  validateServerJson
} from "./mcp-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { useReloadOnChange } from "../../ui/primitives/use-reload-on-change.js";
export type { McpActions, McpConnectorEntry, McpServerEntry, McpToolEntry } from "./mcp-model.js";

export interface McpViewProps {
  mode: ThemeMode;
  actions: McpActions;
  /** Swift `McpProjectTrustBanner` — pending workspace MCP servers. */
  pendingTrustCount?: number;
  onReviewPendingTrust?: () => void;
  /** The open Customize scope is the shared Mokun Chat space, not a project. */
  sharedChatSpace?: boolean;
  /** The focused chat is running: a project's servers wait for it (`awaitsIdleChat`); re-list when it ends. */
  chatRunning?: boolean;
  /** Runtime `mcpConnected` / `mcpTotal`; a change in either re-lists the servers. */
  serverCounts?: { connected: number; total: number } | undefined;
  /** `.mcpb` install; absent → no "Open .mcpb…" button. */
  bundleActions?: McpBundleActions | null | undefined;
  /** A project's pane: one list of what runs in this project, switches for this project only, no catalog. */
  projectScope?: boolean;
}

/** Summary row (Swift MCPView header): enabled / total counts and the Add Server button. */
function McpSummaryBar({
  mode,
  enabledCount,
  total,
  onAdd
}: {
  mode: ThemeMode;
  enabledCount: number;
  total: number;
  onAdd: () => void;
}): JSX.Element {
  return (
    <PaneHeader
      mode={mode}
      inset="page"
      actions={
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          onClick={onAdd}
          style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
        >
          <PhosphorGlyph id="plus" size={iconSizes.inline} />
          {uiText("mcp.view.addServer")}
        </Button>
      }
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Chip mode={mode} glyph="check-circle" tone="success" size="regular">
          {uiText("mcp.view.enabled", { count: enabledCount })}
        </Chip>
        <Chip mode={mode} glyph="stack" size="regular">
          {uiText("mcp.view.total", { count: total })}
        </Chip>
      </div>
    </PaneHeader>
  );
}

function deleteRequest(server: McpServerEntry, onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "mcp.server.delete",
    title: uiText("mcp.rows.deleteTitle", { name: server.name }),
    message: uiText(
      server.scope === "global" ? "mcp.rows.deleteMessageGlobal" : "mcp.rows.deleteMessageProject"
    ),
    confirmLabel: uiText("mcp.rows.deleteButton"),
    onConfirm
  };
}

/** Each call supersedes the earlier ones: a slower, older answer never overwrites a newer one. */
function useLatestCall(): () => () => boolean {
  const counter = useRef(0);
  return () => {
    const token = ++counter.current;
    return () => token === counter.current;
  };
}

export function McpView({
  mode,
  actions,
  pendingTrustCount = 0,
  onReviewPendingTrust,
  sharedChatSpace = false,
  chatRunning = false,
  serverCounts,
  bundleActions,
  projectScope = false
}: McpViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const confirm = useConfirmAlert(mode);
  const [servers, setServers] = useState<McpServerEntry[]>([]);
  const [connectors, setConnectors] = useState<McpConnectorEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addJson, setAddJson] = useState("");
  const [addGlobal, setAddGlobal] = useState(sharedChatSpace);
  const [addError, setAddError] = useState<string | null>(null);
  const probe = useMcpProbe(actions);
  const bundle = useMcpBundle(mode, bundleActions, sharedChatSpace, setAddOpen, () => refresh());
  const clearProbe = probe.clear;
  // A closed add panel forgets its last connection test.
  useEffect(() => {
    if (!addOpen) clearProbe();
  }, [addOpen, clearProbe]);
  /** Edit sheet state (Swift `MCPViewModel.editingServer`). */
  const [editing, setEditing] = useState<McpServerEntry | null>(null);
  const [editJson, setEditJson] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const removeServer = (name: string): void => {
    void actions.remove(name).then((ok) => {
      if (ok) refresh();
      else setError(uiText("mcp.view.removeFailed", { name }));
    });
  };

  const beginRefresh = useLatestCall();
  const refresh = (): void => {
    const latest = beginRefresh();
    setLoading(true);
    void Promise.all([actions.list(), actions.connectors()])
      .then(([nextServers, nextConnectors]) => {
        if (!latest()) return;
        setServers(nextServers);
        setConnectors(nextConnectors);
        setError(null);
      })
      .catch(() => {
        if (latest()) setError(uiText("mcp.view.loadFailed"));
      })
      .finally(() => {
        if (latest()) setLoading(false);
      });
  };

  useEffect(refresh, [actions]);
  useReloadOnChange(chatRunning, refresh, (was, now) => was && !now);
  useReloadOnChange(
    serverCounts ? `${serverCounts.connected}/${serverCounts.total}` : null,
    refresh
  );

  const toggle = (server: McpServerEntry): void => {
    setPending(server.name);
    const wasOn = projectScope ? mcpProjectState(server).on : server.enabled;
    void actions
      .toggle(server.name, !wasOn, projectScope ? "project" : "global")
      .then((ok) => {
        if (ok)
          setServers((prev) =>
            prev.map((row) =>
              row.name !== server.name
                ? row
                : projectScope
                  ? withProjectSwitch(row, !wasOn)
                  : { ...row, enabled: !wasOn }
            )
          );
        else
          setError(
            uiText(wasOn ? "mcp.view.disableFailed" : "mcp.view.enableFailed", {
              name: server.name
            })
          );
      })
      .catch(() => setError(uiText("mcp.view.updateFailed", { name: server.name })))
      .finally(() => setPending(null));
  };

  const reconnect = (server: McpServerEntry): void => {
    setPending(server.name);
    setError(null);
    void actions
      .reconnect(server.name)
      .then((ok) => {
        // refresh() clears the error state — only refresh on success so the
        // failure message survives. Keep the edit sheet open and re-bind it
        // to the refreshed server (tools may have arrived).
        if (ok) {
          void Promise.all([actions.list(), actions.connectors()]).then(
            ([nextServers, nextConnectors]) => {
              setServers(nextServers);
              setConnectors(nextConnectors);
              setEditing((current) =>
                current
                  ? (nextServers.find((row) => row.name === current.name) ?? current)
                  : current
              );
              setError(null);
            }
          );
        } else setError(uiText("mcp.view.reconnectFailed", { name: server.name }));
      })
      .catch(() => setError(uiText("mcp.view.reconnectFailed", { name: server.name })))
      .finally(() => setPending(null));
  };

  const beginEditing = (server: McpServerEntry): void => {
    // Swift `beginEditing`: prefilled editable JSON, no add panel.
    setEditing(server);
    setEditJson(editableServerJson(server));
    setEditError(null);
    setAddOpen(false);
  };

  const updateServer = (server: McpServerEntry): void => {
    const trimmed = editJson.trim();
    if (trimmed.length === 0) {
      setEditError(uiText("mcp.view.pasteFirst"));
      return;
    }
    setPending(server.name);
    setEditError(null);
    void actions
      .update(server.name, trimmed, server.scope)
      .then((ok) => {
        if (ok) {
          setEditing(null);
          setEditJson("");
          refresh();
        } else setEditError(uiText("mcp.view.rejected"));
      })
      .catch((err: unknown) =>
        setEditError(unknownErrorMessage(err, uiText("mcp.view.updateServerFailed")))
      )
      .finally(() => setPending(null));
  };

  /** Swift `MCPViewModel.setToolEnabled`: optimistic local flip, then deny-list save. */
  const setToolEnabled = (server: McpServerEntry, toolName: string, enabled: boolean): void => {
    const tools = (server.tools ?? []).map((tool) =>
      tool.name === toolName ? { ...tool, enabled } : tool
    );
    const disabled = tools.filter((tool) => !tool.enabled).map((tool) => tool.name);
    const patch: Partial<McpServerEntry> = {
      tools,
      ...(disabled.length > 0 ? { disabledTools: disabled } : {})
    };
    setServers((current) =>
      current.map((row) => (row.name === server.name ? { ...row, ...patch } : row))
    );
    if (editing?.name === server.name) {
      setEditing((current) => (current ? { ...current, ...patch } : current));
    }
    void actions
      .setDisabledTools(server.name, disabled)
      .then((ok) => {
        if (!ok) setError(uiText("mcp.view.toolsFailed", { name: server.name }));
      })
      .catch(() => setError(uiText("mcp.view.toolsFailed", { name: server.name })));
  };

  const addJsonServer = (
    json: string,
    scope: "global" | "project",
    pendingKey = "add",
    options?: { waitForAttach?: boolean }
  ): void => {
    if (json.trim().length === 0) return;
    setAddError(null);
    setPending(pendingKey);
    const request =
      options !== undefined ? actions.addJson(json, scope, options) : actions.addJson(json, scope);
    void request
      .then((ok) => {
        if (ok) {
          setAddJson("");
          setAddOpen(false);
          refresh();
        } else {
          setAddError(uiText("mcp.view.rejected"));
        }
      })
      .catch(() => setAddError(uiText("mcp.view.addFailed")))
      .finally(() => setPending(null));
  };

  const connectConnector = (connector: McpConnectorEntry): void => {
    // Swift `connectConnector`: write mcp.json and return immediately so OAuth
    // can open the browser in the background (`waitForAttach: false`).
    addJsonServer(connector.json, "global", connector.id, { waitForAttach: false });
  };

  const addPanel =
    addOpen &&
    (bundle.element ?? (
      <McpPaneAddPanel
        mode={mode}
        json={addJson}
        global={addGlobal}
        busy={pending !== null}
        error={addError ?? bundle.pickError ?? probe.error}
        onJsonChange={setAddJson}
        {...(projectScope ? {} : { onGlobalChange: setAddGlobal })}
        onAdd={() => addJsonServer(addJson, addGlobal ? "global" : "project")}
        onClose={() => setAddOpen(false)}
        onTest={probe.test ? () => probe.test?.(addJson) : undefined}
        testing={probe.testing}
        probe={probe.summary}
        {...bundle.trigger}
      />
    ));

  const enabledCount = servers.filter((server) => server.enabled).length;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        height: "100%",
        overflowY: "auto"
      }}
    >
      {projectScope ? null : (
        <McpSummaryBar
          mode={mode}
          enabledCount={enabledCount}
          total={servers.length}
          onAdd={() => setAddOpen((open) => !open)}
        />
      )}

      {pendingTrustCount > 0 && onReviewPendingTrust ? (
        <McpTrustBanner
          mode={mode}
          pendingCount={pendingTrustCount}
          onReview={onReviewPendingTrust}
        />
      ) : null}

      {error ? (
        <InlineError mode={mode} size="body" margin="8px 32px 0">
          {error}
        </InlineError>
      ) : null}

      {projectScope ? null : addPanel}

      {/* Edit sheet (Swift `McpServerEditorPanel`). */}
      {editing ? (
        <McpServerEditorPanel
          mode={mode}
          server={editing}
          json={editJson}
          busy={pending !== null}
          error={editError}
          onJsonChange={setEditJson}
          onSave={() => {
            if (editing) updateServer(editing);
          }}
          onReconnect={() => {
            if (editing) reconnect(editing);
          }}
          onClose={() => {
            setEditing(null);
            setEditJson("");
            setEditError(null);
          }}
          onSetToolEnabled={(toolName, enabled) => {
            if (editing) setToolEnabled(editing, toolName, enabled);
          }}
        />
      ) : null}

      {/* Server list with scope sections. */}
      {loading && servers.length === 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "12px 16px" }}>
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              aria-hidden="true"
              className="cx-skeleton cx-fade-in"
              style={{
                height: 56,
                borderRadius: radii.control,
                background: withAlpha(palette.panelMuted, 0.6)
              }}
            />
          ))}
        </div>
      ) : servers.length === 0 ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 14,
            padding: "28px 20px 20px"
          }}
        >
          <Icon id="mcp" size={iconSizes.display} />
          <span style={{ ...roleStyle("panelTitle"), color: palette.ink }}>
            {uiText("mcp.view.emptyTitle")}
          </span>
          <span
            style={{
              ...sizeStyle("sectionTitle"),
              color: palette.inkSecondary,
              textAlign: "center",
              maxWidth: 340
            }}
          >
            {uiText("mcp.view.emptyText")}
          </span>
        </div>
      ) : projectScope ? (
        <McpProjectList
          mode={mode}
          servers={servers}
          pending={pending}
          onToggle={toggle}
          onEdit={beginEditing}
          onRemove={(server) => confirm.ask(deleteRequest(server, () => removeServer(server.name)))}
        />
      ) : (
        <McpServerList
          mode={mode}
          servers={servers}
          pending={pending}
          sharedChatSpace={sharedChatSpace}
          onToggle={toggle}
          onEdit={beginEditing}
          onSignInAgain={reconnect}
          onRemove={(server) => confirm.ask(deleteRequest(server, () => removeServer(server.name)))}
        />
      )}

      {/* Connector catalog (Swift `McpConnectorCatalogView`). */}
      {connectors.length > 0 && !projectScope ? (
        <div style={{ flexShrink: 0 }}>
          <McpConnectorGrid
            mode={mode}
            connectors={connectors}
            servers={servers}
            connectingId={
              pending !== null && connectors.some((c) => c.id === pending) ? pending : null
            }
            onConnect={connectConnector}
          />
        </div>
      ) : null}
      {projectScope ? addPanel : null}
      {projectScope ? (
        <div style={{ padding: `0 ${SHELL_MODAL_METRICS.contentInset}px 20px` }}>
          <Button
            mode={mode}
            variant="primary"
            size="compact"
            onClick={() => setAddOpen((open) => !open)}
            style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
          >
            <PhosphorGlyph id="plus" size={iconSizes.inline} />
            {uiText("mcp.project.add")}
          </Button>
        </div>
      ) : null}

      {confirm.element}
    </div>
  );
}
