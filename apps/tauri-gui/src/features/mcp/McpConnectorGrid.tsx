/**
 * Connector catalog grid (Swift `McpConnectorCatalogView`): official remote
 * MCP recipes; Connect reuses the add-server path, it does not pin tools on a
 * chat prefix. Extracted from `McpView` to keep each module under the
 * structural-debt trigger.
 */

import type { JSX } from "react";
import { Icon } from "../../ui/icons/Icon.js";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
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
import type { McpConnectorEntry, McpServerEntry } from "./mcp-model.js";
import { isConnectorInstalled } from "./mcp-connector-install.js";
import { McpBrandIcon } from "./McpBrandIcon.js";
import { uiText } from "../../i18n/ui-text.js";

export interface McpConnectorGridProps {
  mode: ThemeMode;
  connectors: McpConnectorEntry[];
  /** Live server list — drives Connected vs Connect (Swift `isInstalled`). */
  servers: McpServerEntry[];
  /** Swift `connectingId` — only the in-flight connector shows a spinner. */
  connectingId: string | null;
  /** Adds the connector through the existing global add owner (OAuth remotes). */
  onConnect: (connector: McpConnectorEntry) => void;
}

function ConnectButton(props: {
  mode: ThemeMode;
  name: string;
  connecting: boolean;
  disabled: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <Button
      mode={props.mode}
      variant="secondary"
      size="compact"
      aria-label={uiText("mcp.connectors.addLabel", { name: props.name })}
      disabled={props.disabled}
      title={uiText("mcp.connectors.addTitle")}
      onClick={props.onClick}
      style={{ alignSelf: "flex-start", flexShrink: 0 }}
    >
      {/* Swift sets the 14 pt font on the label Text, not the button style. */}
      <span style={{ ...sizeStyle("body") }}>
        {uiText(props.connecting ? "mcp.connectors.connecting" : "mcp.connectors.connect")}
      </span>
    </Button>
  );
}

export function McpConnectorGrid({
  mode,
  connectors,
  servers,
  connectingId,
  onConnect
}: McpConnectorGridProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("mcp.connectors.label")}
      style={{
        padding: `14px ${SHELL_MODAL_METRICS.contentInset}px`,
        background: palette.windowBackground
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginBottom: 12,
          color: palette.ink
        }}
      >
        <Icon id="mcp" size={iconSizes.prominent} />
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", ...roleStyle("sectionTitle") }}>
            {uiText("mcp.connectors.title")}
          </span>
          <span
            style={{
              display: "block",
              ...roleStyle("body", "inherit"),
              color: palette.inkMuted
            }}
          >
            {uiText("mcp.connectors.subtitle")}
          </span>
        </span>
      </div>
      <ul
        style={{
          display: "grid",
          /* Swift LazyVGrid adaptive(min 280, max 400): pack by the minimum so
             a ~1240px pane gets 4 columns. CSS auto-fill with a definite max
             packs by the max instead (2×400) and doubles the catalog height. */
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          justifyContent: "start",
          gap: 12,
          listStyle: "none",
          margin: 0,
          padding: 0
        }}
      >
        {connectors.map((connector) => {
          const installed = isConnectorInstalled(connector, servers);
          const connecting = connectingId === connector.id;
          return (
            <li
              key={connector.id}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 10,
                minHeight: 118,
                maxWidth: 400,
                /* Swift strokes straddle the 123 pt frame; CSS borders sit
                   inside, so trim 1 px of vertical inset to keep the pitch. */
                padding: "12px 12px",
                borderRadius: radii.panel,
                background: withAlpha(palette.panelMuted, 0.58),
                border: `1px solid ${withAlpha(palette.borderSoft, 0.72)}`,
                listStyle: "none"
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <McpBrandIcon mode={mode} iconSvg={connector.iconSvg} title={connector.title} />
                <span
                  style={{
                    ...roleStyle("sectionTitle"),
                    color: palette.ink,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap"
                  }}
                >
                  {connector.title}
                </span>
              </span>
              <span
                style={{
                  flex: 1,
                  ...roleStyle("body", "inherit"),
                  color: palette.inkMuted,
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden"
                }}
              >
                {connector.subtitle}
              </span>
              {installed && !connecting ? (
                <span
                  aria-label={uiText("mcp.connectors.connectedLabel", { name: connector.title })}
                  style={{
                    width: "100%",
                    minHeight: 32,
                    borderRadius: radii.control,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: withAlpha(palette.success, 0.14),
                    color: palette.success,
                    ...sizeStyle("body", "semibold"),
                    flexShrink: 0
                  }}
                >
                  {uiText("mcp.connectors.connected")}
                </span>
              ) : (
                <ConnectButton
                  mode={mode}
                  name={connector.title}
                  connecting={connecting}
                  disabled={connectingId !== null}
                  onClick={() => onConnect(connector)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
