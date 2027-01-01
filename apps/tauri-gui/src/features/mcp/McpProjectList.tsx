/**
 * "In this project": every connector that runs in one project — the app's and the project's own — each
 * with its origin and a switch that speaks for this project only. An app connector the app itself
 * switched off reads inactive with its reason; the project's own rows keep edit and delete.
 */

import type { JSX } from "react";
import { paletteFor, withAlpha, type ThemeMode, radii, roleStyle } from "../../ui/theme/tokens.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { uiText } from "../../i18n/ui-text.js";
import { mcpProjectState, mcpSignInStatus, type McpServerEntry } from "./mcp-model.js";
import { McpServerRowText, McpStatusDot, ROW_INSET, RowIconButton } from "./McpServerRows.js";

export interface McpProjectListProps {
  mode: ThemeMode;
  servers: McpServerEntry[];
  /** Shared mutation in-flight name. */
  pending: string | null;
  onToggle: (server: McpServerEntry) => void;
  onEdit: (server: McpServerEntry) => void;
  onRemove: (server: McpServerEntry) => void;
}

function McpProjectRow({
  mode,
  server,
  pending,
  onToggle,
  onEdit,
  onRemove
}: Omit<McpProjectListProps, "servers"> & { server: McpServerEntry }): JSX.Element {
  const palette = paletteFor(mode);
  const state = mcpProjectState(server);
  const shown = { ...server, enabled: state.on };
  const signIn = state.on ? mcpSignInStatus(server) : null;
  return (
    <li
      className="cx-hover-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 68,
        padding: `0 ${ROW_INSET}px`,
        background: palette.panelBackground,
        listStyle: "none",
        opacity: state.offInApp ? 0.6 : 1
      }}
    >
      <McpStatusDot palette={palette} server={shown} attention={signIn !== null} />
      <McpServerRowText
        palette={palette}
        server={shown}
        badge={uiText(state.projectOwned ? "mcp.rows.badgeProject" : "mcp.rows.badgeGlobal")}
        badgeFill={withAlpha(state.projectOwned ? palette.inkSecondary : palette.accent, 0.8)}
        status={{
          text: state.offInApp
            ? uiText("mcp.project.offInApp")
            : server.blocked
              ? uiText("mcp.project.blocked")
              : signIn,
          failure: undefined
        }}
      />
      <Switch
        mode={mode}
        checked={state.on}
        disabled={state.offInApp || pending !== null}
        label={uiText("mcp.rows.enable", { name: server.name })}
        size="small"
        onToggle={() => onToggle(server)}
      />
      {state.editable ? (
        <>
          <RowIconButton
            mode={mode}
            danger={false}
            label={uiText("mcp.rows.edit", { name: server.name })}
            title={uiText("mcp.rows.editTitle")}
            glyph="pencil"
            disabled={pending !== null}
            onClick={() => onEdit(server)}
          />
          <RowIconButton
            mode={mode}
            danger
            label={uiText("mcp.rows.remove", { name: server.name })}
            title={uiText("mcp.rows.removeTitle")}
            glyph="trash"
            onClick={() => onRemove(server)}
          />
        </>
      ) : null}
    </li>
  );
}

/** The project's own servers first, then the app's, each group in the order the runtime listed it. */
function projectFirst(servers: McpServerEntry[]): McpServerEntry[] {
  const own = servers.filter((server) => mcpProjectState(server).projectOwned);
  return [...own, ...servers.filter((server) => !own.includes(server))];
}

export function McpProjectList({ mode, servers, ...rest }: McpProjectListProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="list"
      aria-label={uiText("mcp.project.title")}
      style={{
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: `14px ${SHELL_MODAL_METRICS.contentInset}px`
      }}
    >
      <span style={{ ...roleStyle("body", "semibold"), color: palette.inkSecondary }}>
        {uiText("mcp.project.title")}
      </span>
      <ul
        role="presentation"
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          overflow: "hidden",
          borderRadius: radii.panel,
          background: withAlpha(palette.panelMuted, 0.58),
          border: `1px solid ${withAlpha(palette.borderSoft, 0.72)}`,
          display: "flex",
          flexDirection: "column",
          gap: 1
        }}
      >
        {projectFirst(servers).map((server) => (
          <McpProjectRow key={server.name} mode={mode} server={server} {...rest} />
        ))}
      </ul>
    </div>
  );
}
