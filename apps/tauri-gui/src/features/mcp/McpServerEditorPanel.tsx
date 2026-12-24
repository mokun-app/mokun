/**
 * MCP server editor panel (Swift `McpServerEditorPanel` + tool list): JSON
 * edit for custom servers, per-tool deny-list toggles for any server
 * (bundled included — the tools list is not a launch-config edit). Extracted
 * from `McpView` to keep each module under the structural-debt trigger.
 */

import { TextArea } from "../../ui/primitives/TextField.js";
import type { JSX } from "react";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle,
  inkStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  editPointsElsewhere,
  readStartInProject,
  validateServerJson,
  withStartInProject,
  type McpServerEntry
} from "./mcp-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface McpServerEditorPanelProps {
  mode: ThemeMode;
  server: McpServerEntry;
  json: string;
  /** Save in flight. */
  busy: boolean;
  error: string | null;
  onJsonChange: (json: string) => void;
  onSave: () => void;
  onClose: () => void;
  /** Canonical `reconnectMcpServer` — lives in the edit sheet (not the list row). */
  onReconnect: () => void;
  /** Canonical `setMcpDisabledTools` plane (bundled servers included). */
  onSetToolEnabled: (toolName: string, enabled: boolean) => void;
}

function ReconnectButton({
  mode,
  name,
  busy,
  onClick
}: {
  mode: ThemeMode;
  name: string;
  busy: boolean;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      aria-label={uiText("mcp.editor.reconnectLabel", { name })}
      title={uiText("mcp.editor.reconnectTitle")}
      disabled={busy}
      onClick={onClick}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        height: 28,
        padding: "0 10px",
        borderRadius: radii.row,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.72)}`,
        background: withAlpha(palette.panelMuted, 0.5),
        color: palette.inkSecondary,
        ...sizeStyle("body", "semibold")
      }}
    >
      <PhosphorGlyph id="circle-notch" size={iconSizes.inline} />
      {uiText("mcp.editor.reconnect")}
    </button>
  );
}

function StartInProjectRow({
  mode,
  json,
  disabled,
  onJsonChange
}: {
  mode: ThemeMode;
  json: string;
  disabled: boolean;
  onJsonChange: (json: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const on = readStartInProject(json);
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", ...sizeStyle("body", "semibold"), color: palette.ink }}>
          {uiText("mcp.editor.startInProject")}
        </span>
        <span style={{ display: "block", ...sizeStyle("body"), color: palette.inkMuted }}>
          {uiText("mcp.editor.startInProjectHint")}
        </span>
      </span>
      <Switch
        mode={mode}
        checked={on}
        disabled={disabled}
        label={uiText("mcp.editor.startInProject")}
        tone="accent"
        onToggle={() => onJsonChange(withStartInProject(json, !on))}
      />
    </div>
  );
}

/**
 * What is stored beside the JSON, by name only, and what saving the JSON as it stands does with it:
 * kept, or removed because the server now points elsewhere.
 */
function StoredValueNames({
  mode,
  server,
  json
}: {
  mode: ThemeMode;
  server: McpServerEntry;
  json: string;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const elsewhere = editPointsElsewhere(server, json);
  const groups = [
    { label: uiText("mcp.editor.storedEnv"), names: server.envNames ?? [] },
    { label: uiText("mcp.editor.storedHeaders"), names: server.headerNames ?? [] }
  ].filter((group) => group.names.length > 0);
  if (groups.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {groups.map((group) => (
        <div key={group.label} style={{ display: "flex", gap: 8, ...sizeStyle("body") }}>
          <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
            {group.label}
          </span>
          <span
            style={{
              fontFamily: "ui-monospace, monospace",
              color: palette.inkSecondary,
              overflowWrap: "anywhere",
              minWidth: 0
            }}
          >
            {group.names.join(", ")}
          </span>
        </div>
      ))}
      {elsewhere === null ? null : (
        <span
          style={{
            ...sizeStyle("body"),
            color: elsewhere ? palette.danger : palette.inkMuted
          }}
        >
          {uiText(elsewhere ? "mcp.editor.storedRemoved" : "mcp.editor.storedKept")}
        </span>
      )}
    </div>
  );
}

function ToolRow({
  mode,
  serverName,
  tool,
  busy,
  onSetToolEnabled
}: {
  mode: ThemeMode;
  serverName: string;
  tool: NonNullable<McpServerEntry["tools"]>[number];
  busy: boolean;
  onSetToolEnabled: (toolName: string, enabled: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "2px 0"
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: "block",
            fontFamily: "ui-monospace, monospace",
            ...sizeStyle("body"),
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {tool.name}
        </span>
        {tool.description ? (
          <span
            style={{
              display: "-webkit-box",
              ...sizeStyle("body"),
              color: palette.inkMuted,
              overflow: "hidden",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical"
            }}
          >
            {tool.description}
          </span>
        ) : null}
      </span>
      <Switch
        mode={mode}
        checked={tool.enabled}
        disabled={busy}
        label={uiText("mcp.editor.toolToggle", { tool: tool.name, server: serverName })}
        tone="accent"
        onToggle={() => onSetToolEnabled(tool.name, !tool.enabled)}
      />
    </div>
  );
}

export function McpServerEditorPanel({
  mode,
  server,
  json,
  busy,
  error,
  onJsonChange,
  onSave,
  onClose,
  onReconnect,
  onSetToolEnabled
}: McpServerEditorPanelProps): JSX.Element {
  const palette = paletteFor(mode);
  const title = uiText(server.bundled ? "mcp.editor.toolsTitle" : "mcp.editor.editTitle", {
    name: server.name
  });
  const subtitle = server.bundled
    ? uiText("mcp.editor.bundledSubtitle")
    : uiText("mcp.editor.editSubtitle");
  const jsonProblem = json.trim().length > 0 ? validateServerJson(json) : null;
  const emptyToolsMessage =
    server.enabled && server.awaitsIdleChat
      ? uiText("mcp.rows.awaitsIdleChat")
      : server.enabled && !server.connected
        ? (server.connectError ?? uiText("mcp.editor.notConnected"))
        : uiText("mcp.editor.enableToList");

  return (
    <div
      style={{
        margin: "10px 32px",
        padding: 16,
        background: withAlpha(palette.chromeFill, 0.42),
        display: "flex",
        flexDirection: "column",
        gap: 10
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1 }}>
          <div
            style={{
              fontFamily: '"Mokun Prose", Palatino, Georgia, serif',
              ...sizeStyle("heading", "semibold"),
              color: palette.ink
            }}
          >
            {title}
          </div>
          <div style={{ ...sizeStyle("sectionTitle"), color: palette.inkSecondary, marginTop: 2 }}>
            {subtitle}
          </div>
        </div>
        <button
          type="button"
          aria-label={uiText("mcp.editor.close")}
          onClick={onClose}
          style={{ color: palette.inkSecondary }}
        >
          <span aria-hidden="true">
            <PhosphorGlyph id="x" size={iconSizes.inline} />
          </span>
        </button>
      </div>

      {!server.bundled ? (
        <>
          <TextArea
            mode={mode}
            fluid
            mono
            aria-label={uiText("mcp.editor.jsonLabel")}
            value={json}
            rows={5}
            onChange={(event) => onJsonChange(event.target.value)}
          />
          {jsonProblem ? <span style={inkStyle(palette.danger, "body")}>{jsonProblem}</span> : null}
          <StoredValueNames mode={mode} server={server} json={json} />
          {server.transport === "stdio" ? (
            <StartInProjectRow
              mode={mode}
              json={json}
              disabled={busy || jsonProblem !== null}
              onJsonChange={onJsonChange}
            />
          ) : null}
        </>
      ) : null}

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: 10,
          borderRadius: radii.row,
          background: withAlpha(palette.panelBackground, 0.72)
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ ...sizeStyle("body", "semibold"), color: palette.inkSecondary, flex: 1 }}>
            {uiText("mcp.editor.tools")}
          </span>
          {!server.bundled && !server.awaitsIdleChat ? (
            <ReconnectButton mode={mode} name={server.name} busy={busy} onClick={onReconnect} />
          ) : null}
        </div>
        {(server.tools ?? []).length === 0 ? (
          <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkMuted }}>
            {emptyToolsMessage}
          </p>
        ) : (
          <div style={{ maxHeight: 280, overflowY: "auto" }}>
            {(server.tools ?? []).map((tool) => (
              <ToolRow
                key={tool.name}
                mode={mode}
                serverName={server.name}
                tool={tool}
                busy={busy}
                onSetToolEnabled={onSetToolEnabled}
              />
            ))}
          </div>
        )}
      </div>

      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}

      {!server.bundled ? (
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button
            mode={mode}
            variant="primary"
            aria-label={uiText("mcp.editor.saveLabel")}
            disabled={busy || json.trim().length === 0 || jsonProblem !== null}
            onClick={onSave}
          >
            {uiText(busy ? "mcp.editor.saving" : "mcp.editor.save")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
