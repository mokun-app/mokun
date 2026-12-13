/**
 * The permission editor's Connections group: one chip per connection the agent
 * may use ("Name · all tools" or "Name · 3 tools") that opens its tool list
 * under the row, a dashed chip per connection not allowed yet, and "+ Connect"
 * for the Customize pane. A connection is its tools: nothing is granted by
 * opening one.
 */

import { useState, type JSX } from "react";
import {
  connectionGranted,
  type GrantChange,
  type GrantConnectionView,
  type GrantToolView
} from "../../domain/agent-grant-sections.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { AddChip } from "./AgentChips.js";
import { GrantChip, PermissionGroup } from "./AgentPermissionChip.js";
import {
  removedChips,
  muted,
  tagOf,
  usageOf,
  type SectionProps
} from "./AgentPermissionSections.js";

/** The server's own claim about a tool, as a caption; nothing when it made none. */
function ToolRow({
  mode,
  connection,
  tool,
  locked,
  onTool
}: {
  mode: ThemeMode;
  connection: GrantConnectionView;
  tool: GrantToolView;
  locked: boolean;
  onTool: (change: GrantChange) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
      <input
        type="checkbox"
        checked={tool.allowed}
        disabled={locked || !connection.connected}
        aria-label={tool.label}
        onChange={(event) =>
          onTool({
            kind: "tool",
            server: connection.server,
            tool: tool.name,
            allowed: event.target.checked
          })
        }
      />
      <span style={{ display: "grid", gap: 2, flex: 1 }}>
        <span style={{ ...sizeStyle("bodySmall"), color: palette.ink }}>{tool.label}</span>
        {tool.hint ? (
          <span style={muted(mode)}>{uiText(`agents.permissions.toolHint.${tool.hint}`)}</span>
        ) : null}
      </span>
    </li>
  );
}

/** The tools behind a connection and the server-wide switch; every change goes to the runtime. */
function ConnectionDetail({
  mode,
  connection,
  locked,
  onChange
}: {
  mode: ThemeMode;
  connection: GrantConnectionView;
  locked: boolean;
  onChange: (change: GrantChange) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const wide = uiText("agents.permissions.allToolsSwitch", { name: connection.label });
  return (
    <div style={{ flexBasis: "100%", display: "grid", gap: 8 }}>
      {connection.connected ? null : (
        <span style={muted(mode)}>{uiText("agents.permissions.notConnected")}</span>
      )}
      {connection.connected ? (
        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Switch
            mode={mode}
            size="small"
            checked={connection.allTools}
            disabled={locked}
            label={wide}
            onToggle={() =>
              onChange({ kind: "serverWide", server: connection.server, on: !connection.allTools })
            }
          />
          <span style={{ ...sizeStyle("bodySmall"), color: palette.ink }}>{wide}</span>
        </label>
      ) : null}
      <ul style={{ listStyle: "none", margin: 0, padding: "0 0 0 8px", display: "grid", gap: 6 }}>
        {connection.tools.map((tool) => (
          <ToolRow
            key={tool.name}
            mode={mode}
            connection={connection}
            tool={tool}
            locked={locked}
            onTool={onChange}
          />
        ))}
      </ul>
    </div>
  );
}

function ConnectionChip({
  props,
  connection,
  open,
  onToggle,
  onConnect
}: {
  props: SectionProps;
  connection: GrantConnectionView;
  open: boolean;
  onToggle: () => void;
  onConnect: () => void;
}): JSX.Element {
  const { mode, locked } = props;
  const remove: GrantChange = { kind: "removeServer", server: connection.server };
  const count = connection.tools.filter((tool) => tool.allowed).length;
  const use = usageOf(props, connection);
  const removeRow = (): void => {
    props.apply(remove);
    if (open) onToggle();
  };
  return (
    <GrantChip
      mode={mode}
      tag={tagOf(props, "connections", connection.server, connection.rules)}
      title={use.title}
      removeLabel={uiText("agents.permissions.removeConnection", { name: connection.label })}
      disabled={locked}
      onRemove={removeRow}
      undoLabel=""
      onUndo={() => undefined}
      lead={
        <button
          type="button"
          aria-expanded={open}
          aria-label={uiText("agents.permissions.tools", { name: connection.label })}
          onClick={onToggle}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            whiteSpace: "nowrap",
            color: "inherit",
            font: "inherit"
          }}
        >
          <strong style={{ fontWeight: "inherit" }}>{connection.label}</strong>
          <span style={muted(mode)}>
            {"· "}
            {connection.allTools
              ? uiText("agents.permissions.allTools")
              : uiText("agents.permissions.toolCount", { count })}
          </span>
          <PhosphorGlyph id={open ? "caret-down" : "caret-right"} size={iconSizes.chevron} />
        </button>
      }
      sub={use.sub}
      control={
        connection.connected ? undefined : (
          <AddChip mode={mode} onClick={onConnect}>
            {uiText("agents.permissions.connect")}
          </AddChip>
        )
      }
    />
  );
}

export function ConnectionsSection(props: SectionProps & { onConnect: () => void }): JSX.Element {
  const { mode, sections, locked } = props;
  const [open, setOpen] = useState<string | null>(null);
  const granted = sections.connections.filter(connectionGranted);
  const offered = sections.connections.filter((connection) => !connectionGranted(connection));
  const detail = sections.connections.find((connection) => connection.server === open);
  return (
    <PermissionGroup
      mode={mode}
      title={uiText("agents.permissions.connections")}
      note={uiText("agents.permissions.note.connections")}
      glyph="plug"
      add={
        <AddChip
          mode={mode}
          label={uiText("agents.permissions.addAria.connections")}
          disabled={locked}
          onClick={props.onConnect}
        >
          {uiText("agents.permissions.addLabel.connections")}
        </AddChip>
      }
      below={
        detail ? (
          <ConnectionDetail
            mode={mode}
            connection={detail}
            locked={locked}
            onChange={props.apply}
          />
        ) : null
      }
    >
      {granted.map((connection) => (
        <ConnectionChip
          key={connection.server}
          props={props}
          connection={connection}
          open={open === connection.server}
          onToggle={() => setOpen(open === connection.server ? null : connection.server)}
          onConnect={props.onConnect}
        />
      ))}
      {removedChips(props, "connections")}
      {offered.map((connection) => (
        <AddChip
          key={connection.server}
          mode={mode}
          disabled={locked}
          onClick={() => {
            // Nothing is granted by the click: the person picks the tools.
            if (connection.connected) setOpen(connection.server);
            else props.onConnect();
          }}
        >
          {connection.label}
          {connection.connected ? null : (
            <span style={muted(mode)}>{uiText("agents.permissions.connect")}</span>
          )}
        </AddChip>
      ))}
    </PermissionGroup>
  );
}
