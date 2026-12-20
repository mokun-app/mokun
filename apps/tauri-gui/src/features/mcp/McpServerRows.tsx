/**
 * MCP server list (Swift `MCPView` `List(.inset)`): pinned scope section
 * headers, then rows with status dot, scope/bundled capsule, command/url
 * subtitle, transport caption, a small switch, the bordered edit/tools icon
 * button and the danger remove (it asks first). Reconnect lives in the edit sheet
 * (Swift has no row reconnect chrome).
 *
 * Measured from the Swift capture: header band 41 px + 2 px bar shadow, a
 * 9 px list inset, rows 68 px + 1 px separator inset to the text column
 * (x + 38) and 17 px from the trailing edge; row insets 18 px.
 */

import { useState, type JSX } from "react";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  lineHeights,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { mcpNeedsReconnect, mcpSignInStatus, type McpServerEntry } from "./mcp-model.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { uiText } from "../../i18n/ui-text.js";

export interface McpServerRowProps {
  mode: ThemeMode;
  server: McpServerEntry;
  /** Shared mutation in-flight name. */
  pending: string | null;
  onToggle: (server: McpServerEntry) => void;
  onEdit: (server: McpServerEntry) => void;
  /** Asks to remove the server (a modal alert). */
  onRemove: (server: McpServerEntry) => void;
  /** The one way back for a connector that needs a sign-in: the reconnect that may open the browser. */
  onSignInAgain?: ((server: McpServerEntry) => void) | undefined;
  /** The open scope is the shared chat space, not a project (badge says SHARED). */
  sharedChatSpace?: boolean;
}

const ROW_HEIGHT = 68;
export const ROW_INSET = 18;
/** Row inset + 8 px dot + 12 px spacing: where the text column starts. */
const TEXT_LEADING = ROW_INSET + 8 + 12;

function scopeBadgeLabel(server: McpServerEntry, sharedChatSpace: boolean): string | null {
  if (server.bundled) {
    const surfaces = server.surfaces ?? [];
    if (surfaces.length > 0 && surfaces.every((s) => s === "code")) {
      return uiText("mcp.rows.badgeCode");
    }
    return uiText("mcp.rows.badgeBundled");
  }
  if (server.scope === "global") return uiText("mcp.rows.badgeGlobal");
  if (server.scope) {
    return uiText(sharedChatSpace ? "mcp.rows.badgeShared" : "mcp.rows.badgeProject");
  }
  return null;
}

/** Swift `MokunIconButtonStyle` / `MokunDangerIconButtonStyle` (28 pt). */
export function RowIconButton({
  mode,
  danger,
  label,
  title,
  glyph,
  disabled,
  onClick
}: {
  mode: ThemeMode;
  danger: boolean;
  label: string;
  title: string;
  glyph: string;
  disabled?: boolean;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  if (danger) {
    return (
      <Button
        mode={mode}
        variant="danger"
        iconOnly
        aria-label={label}
        title={title}
        disabled={disabled}
        onClick={onClick}
        style={{
          flexShrink: 0
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.title} />
      </Button>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="cx-btn-icon"
      style={{
        width: 32,
        height: 32,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.row,
        color: palette.inkMuted,
        background: withAlpha(palette.chromeRaised, 0.58),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.62)}`
      }}
    >
      <PhosphorGlyph id={glyph} size={iconSizes.title} />
    </button>
  );
}

function ScopeBadge({ label, fill }: { label: string; fill: string }): JSX.Element {
  return (
    <span
      style={{
        padding: "2px 6px",
        borderRadius: radii.pill,
        background: fill,
        color: "#fff",
        ...sizeStyle("badge", "bold"),
        lineHeight: lineHeights.micro
      }}
    >
      {label}
    </span>
  );
}

/** The name, command and status lines of one row. */
export function McpServerRowText({
  palette,
  server,
  badge,
  badgeFill,
  status
}: {
  palette: ReturnType<typeof paletteFor>;
  server: McpServerEntry;
  badge: string | null;
  badgeFill: string;
  /** Sign-in status, else the connect failure (with its full text as the tooltip). */
  status: { text: string | null; failure: string | undefined };
}): JSX.Element {
  return (
    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ ...roleStyle("sectionTitle"), color: palette.ink }}>{server.name}</span>
        {badge ? <ScopeBadge label={badge} fill={badgeFill} /> : null}
      </span>
      <span
        style={{
          display: "block",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: palette.inkMuted,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          ...roleStyle("body", "inherit")
        }}
      >
        {server.command ??
          server.url ??
          uiText(server.bundled ? "mcp.rows.bundledServer" : "mcp.rows.configuredServer")}
      </span>
      <span
        title={status.failure}
        style={{
          display: "block",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: palette.inkMuted,
          ...roleStyle("bodySmall", "semibold")
        }}
      >
        {status.text ?? status.failure ?? server.transport.toUpperCase()}
      </span>
      {server.awaitsIdleChat ? (
        <span
          style={{
            display: "block",
            color: palette.inkMuted,
            ...roleStyle("bodySmall", "inherit")
          }}
        >
          {uiText("mcp.rows.awaitsIdleChat")}
        </span>
      ) : null}
    </span>
  );
}

/** Swift: sign-in or enabled-but-unreachable → warning, running → success, off → muted. */
export function McpStatusDot({
  palette,
  server,
  attention
}: {
  palette: ReturnType<typeof paletteFor>;
  server: McpServerEntry;
  attention: boolean;
}): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: attention
          ? palette.warning
          : server.enabled && !server.awaitsIdleChat
            ? palette.success
            : withAlpha(palette.inkMuted, server.awaitsIdleChat ? 0.6 : 0.3),
        flexShrink: 0
      }}
    />
  );
}

export function McpServerRow({
  mode,
  server,
  pending,
  onToggle,
  onEdit,
  onRemove,
  onSignInAgain,
  sharedChatSpace = false
}: McpServerRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const signIn = mcpSignInStatus(server);
  const needsReconnect = mcpNeedsReconnect(server);
  const connectError = needsReconnect ? server.connectError : undefined;
  const signingIn = pending === server.name;
  const badge = scopeBadgeLabel(server, sharedChatSpace);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const menuEntries: MenuEntry[] = [
    {
      kind: "item",
      id: "edit",
      label: uiText(server.bundled ? "mcp.rows.menuTools" : "mcp.rows.menuEdit"),
      disabled: pending !== null,
      onSelect: () => onEdit(server)
    },
    ...(server.bundled
      ? []
      : [
          { kind: "separator", id: "sep" } as const,
          {
            kind: "item",
            id: "delete",
            label: uiText("mcp.rows.menuDelete"),
            destructive: true,
            onSelect: () => onRemove(server)
          } as const
        ])
  ];
  const badgeFill = server.bundled
    ? withAlpha(palette.inkSecondary, 0.85)
    : server.scope === "global"
      ? withAlpha(palette.accent, 0.82)
      : withAlpha(palette.inkSecondary, 0.78);
  return (
    <li
      className="cx-hover-row"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuAt({ x: event.clientX, y: event.clientY });
      }}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 12,
        height: ROW_HEIGHT,
        boxSizing: "content-box",
        padding: `0 ${ROW_INSET}px`,
        background: palette.panelBackground,
        listStyle: "none"
      }}
    >
      <McpStatusDot
        palette={palette}
        server={server}
        attention={signIn !== null || needsReconnect}
      />
      <McpServerRowText
        palette={palette}
        server={server}
        badge={badge}
        badgeFill={badgeFill}
        status={{ text: signIn, failure: connectError }}
      />
      {signIn !== null && onSignInAgain ? (
        <Button
          mode={mode}
          variant="ghost"
          size="compact"
          disabled={signingIn}
          onClick={() => onSignInAgain(server)}
          style={{ flexShrink: 0, color: palette.accent }}
        >
          {signingIn ? <Spinner size="mini" /> : uiText("mcp.rows.signInAgain")}
        </Button>
      ) : null}
      <Switch
        mode={mode}
        checked={server.enabled}
        disabled={pending !== null}
        label={uiText("mcp.rows.enable", { name: server.name })}
        size="small"
        onToggle={() => onToggle(server)}
      />
      {/* Swift row edit affordance: bundled servers open the tools list only. */}
      <RowIconButton
        mode={mode}
        danger={false}
        label={
          server.bundled
            ? uiText("mcp.rows.tools", { name: server.name })
            : uiText("mcp.rows.edit", { name: server.name })
        }
        title={uiText(server.bundled ? "mcp.rows.toolsTitle" : "mcp.rows.editTitle")}
        glyph="pencil"
        disabled={pending !== null}
        onClick={() => onEdit(server)}
      />
      {!server.bundled ? (
        <RowIconButton
          mode={mode}
          danger
          label={uiText("mcp.rows.remove", { name: server.name })}
          title={uiText("mcp.rows.removeTitle")}
          glyph="trash"
          onClick={() => onRemove(server)}
        />
      ) : null}
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          insetInlineStart: TEXT_LEADING,
          insetInlineEnd: 17,
          bottom: -1,
          height: 1,
          background: withAlpha(palette.borderSoft, 0.75)
        }}
      />
      {menuAt ? (
        <ContextMenu
          mode={mode}
          label={server.name}
          x={menuAt.x}
          y={menuAt.y}
          entries={menuEntries}
          onClose={() => setMenuAt(null)}
        />
      ) : null}
    </li>
  );
}

/** Swift `McpScopeSectionHeader`: the title row above one scope's card. */
export function McpScopeHeader({
  mode,
  title,
  detail,
  glyph
}: {
  mode: ThemeMode;
  title: string;
  detail: string;
  glyph: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="heading"
      aria-level={3}
      aria-label={uiText("mcp.rows.headerLabel", { title, detail })}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "0 0 10px"
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 18,
          height: 18,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          borderRadius: "50%",
          color: withAlpha(palette.accent, 0.88),
          background: withAlpha(palette.accent, 0.12)
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.caption} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <span style={{ ...roleStyle("body", "semibold"), color: palette.inkSecondary }}>
          {title}
        </span>
        <span style={{ ...roleStyle("body", "inherit"), color: palette.inkMuted }}>{detail}</span>
      </span>
    </div>
  );
}

export interface McpServerListProps {
  mode: ThemeMode;
  servers: McpServerEntry[];
  pending: string | null;
  onToggle: (server: McpServerEntry) => void;
  onEdit: (server: McpServerEntry) => void;
  onRemove: (server: McpServerEntry) => void;
  onSignInAgain?: ((server: McpServerEntry) => void) | undefined;
  sharedChatSpace?: boolean;
}

/** Scope-grouped list; Swift caps the `List` so the connector catalog follows. */
export function McpServerList({
  mode,
  servers,
  pending,
  onToggle,
  onEdit,
  onRemove,
  onSignInAgain,
  sharedChatSpace = false
}: McpServerListProps): JSX.Element {
  const groups: Array<{
    key: string;
    header: { title: string; detail: string; glyph: string } | null;
    rows: McpServerEntry[];
  }> = [
    {
      key: "global",
      header: {
        title: uiText("mcp.rows.globalTitle"),
        detail: uiText("mcp.rows.globalDetail"),
        glyph: "globe"
      },
      rows: servers.filter((server) => server.scope === "global")
    },
    {
      key: "project",
      header: {
        title: uiText(sharedChatSpace ? "mcp.rows.sharedTitle" : "mcp.rows.projectTitle"),
        detail: uiText(sharedChatSpace ? "mcp.rows.sharedDetail" : "mcp.rows.projectDetail"),
        glyph: sharedChatSpace ? "chat-circle" : "folder"
      },
      rows: servers.filter((server) => server.scope && server.scope !== "global")
    },
    { key: "other", header: null, rows: servers.filter((server) => !server.scope) }
  ];
  return (
    <div
      role="list"
      aria-label={uiText("mcp.rows.listLabel")}
      style={{
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        gap: 20,
        padding: `14px ${SHELL_MODAL_METRICS.contentInset}px`
      }}
    >
      {groups
        .filter((group) => group.rows.length > 0)
        .map((group) => (
          <div key={group.key} role="presentation">
            {group.header ? <McpScopeHeader mode={mode} {...group.header} /> : null}
            <ul
              role="presentation"
              style={{
                listStyle: "none",
                margin: 0,
                padding: 0,
                overflow: "hidden",
                borderRadius: radii.panel,
                background: withAlpha(paletteFor(mode).panelMuted, 0.58),
                border: `1px solid ${withAlpha(paletteFor(mode).borderSoft, 0.72)}`,
                display: "flex",
                flexDirection: "column",
                gap: 1
              }}
            >
              {group.rows.map((server) => (
                <McpServerRow
                  key={server.name}
                  mode={mode}
                  server={server}
                  pending={pending}
                  onToggle={onToggle}
                  onEdit={onEdit}
                  onRemove={onRemove}
                  onSignInAgain={onSignInAgain}
                  sharedChatSpace={sharedChatSpace}
                />
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
}
