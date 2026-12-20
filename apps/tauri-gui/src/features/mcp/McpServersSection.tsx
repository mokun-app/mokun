/** The server area of the MCP pane: skeleton while loading, the empty state, or the (project or app) list. */

import type { JSX } from "react";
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
import { Icon } from "../../ui/icons/Icon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { uiText } from "../../i18n/ui-text.js";
import type { McpServerEntry } from "./mcp-model.js";
import { McpServerList } from "./McpServerRows.js";
import { McpProjectList } from "./McpProjectList.js";

export interface McpServersSectionProps {
  mode: ThemeMode;
  servers: McpServerEntry[];
  loading: boolean;
  pending: string | null;
  projectScope: boolean;
  sharedChatSpace: boolean;
  onToggle: (server: McpServerEntry) => void;
  onEdit: (server: McpServerEntry) => void;
  onSignInAgain: (server: McpServerEntry) => void;
  onRemove: (server: McpServerEntry) => void;
}

export function McpServersSection({
  mode,
  servers,
  loading,
  pending,
  projectScope,
  sharedChatSpace,
  onToggle,
  onEdit,
  onSignInAgain,
  onRemove
}: McpServersSectionProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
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
          onToggle={onToggle}
          onEdit={onEdit}
          onRemove={onRemove}
        />
      ) : (
        <McpServerList
          mode={mode}
          servers={servers}
          pending={pending}
          sharedChatSpace={sharedChatSpace}
          onToggle={onToggle}
          onEdit={onEdit}
          onSignInAgain={onSignInAgain}
          onRemove={onRemove}
        />
      )}
    </>
  );
}

/** "Add for this project" under a project's list. */
export function McpProjectAddButton({
  mode,
  onClick
}: {
  mode: ThemeMode;
  onClick: () => void;
}): JSX.Element {
  return (
    <div style={{ padding: `0 ${SHELL_MODAL_METRICS.contentInset}px 20px` }}>
      <Button
        mode={mode}
        variant="primary"
        size="compact"
        onClick={onClick}
        style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
      >
        <PhosphorGlyph id="plus" size={iconSizes.inline} />
        {uiText("mcp.project.add")}
      </Button>
    </div>
  );
}
