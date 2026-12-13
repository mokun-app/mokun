/**
 * Step 3: every connector of the runtime's catalog in a grid that scrolls
 * inside its own container, a search field above it, and "Something else?"
 * below (any server not listed, added from its config).
 */

import type { JSX } from "react";
import { useMemo, useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { McpBrandIcon } from "../mcp/McpBrandIcon.js";
import { isConnectorInstalled } from "../mcp/mcp-connector-install.js";
import type { McpConnectorEntry } from "../mcp/mcp-model.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { SomethingElseRow } from "./SomethingElseRow.js";
import { StepHeading } from "./StepHeading.js";
import { useOnboardingConnectors } from "./use-onboarding-connectors.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

function ConnectorTile({
  mode,
  connector,
  connected,
  connecting,
  disabled,
  onConnect
}: {
  mode: ThemeMode;
  connector: McpConnectorEntry;
  connected: boolean;
  connecting: boolean;
  disabled: boolean;
  onConnect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minWidth: 0,
        padding: "12px 14px",
        borderRadius: radii.card,
        listStyle: "none",
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      <McpBrandIcon mode={mode} iconSvg={connector.iconSvg} title={connector.title} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span
          style={{
            ...sizeStyle("sectionTitle", "semibold"),
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {connector.title}
        </span>
        <span
          style={{
            ...sizeStyle("bodySmall"),
            color: palette.inkSecondary,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
          title={connector.subtitle}
        >
          {connector.subtitle}
        </span>
      </div>
      {connected && !connecting ? (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            ...sizeStyle("caption", "semibold"),
            color: palette.success,
            flexShrink: 0
          }}
        >
          <PhosphorGlyph id="check" size={iconSizes.control} />
          {uiText("mcp.connectors.connected")}
        </span>
      ) : (
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          disabled={disabled}
          aria-label={uiText("mcp.connectors.addLabel", { name: connector.title })}
          onClick={onConnect}
        >
          {uiText(connecting ? "mcp.connectors.connecting" : "mcp.connectors.connect")}
        </Button>
      )}
    </li>
  );
}

export function ConnectorsStep({
  mode,
  deps,
  onConnected
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  onConnected: (titles: string[]) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const state = useOnboardingConnectors(deps.mcp, onConnected);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const shown = useMemo(
    () =>
      needle
        ? state.connectors.filter((connector) =>
            `${connector.title} ${connector.subtitle} ${connector.vendor}`
              .toLocaleLowerCase()
              .includes(needle)
          )
        : state.connectors,
    [state.connectors, needle]
  );
  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 24, flexShrink: 0 }}>
        <div style={{ flex: 1 }}>
          <StepHeading
            mode={mode}
            title={uiText("onboarding.connectors.title")}
            subtitle={uiText("onboarding.connectors.subtitle")}
          />
        </div>
        <SearchField
          mode={mode}
          size="large"
          onClear={() => setQuery("")}
          aria-label={uiText("onboarding.connectors.search")}
          placeholder={uiText("onboarding.connectors.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{ width: 240, flexShrink: 0 }}
        />
      </div>
      {state.connectError ? (
        <div role="alert" style={{ color: palette.danger, ...sizeStyle("body"), flexShrink: 0 }}>
          {state.connectError}
        </div>
      ) : null}
      <div
        style={{ flex: 1, minHeight: 0, overflowY: "auto", margin: "0 -8px", padding: "2px 8px" }}
      >
        {state.error ? (
          <InlineError mode={mode} size="body">
            {state.error}
          </InlineError>
        ) : state.loading ? (
          <div style={{ color: palette.inkSecondary, ...sizeStyle("body") }}>
            {uiText("onboarding.connectors.loading")}
          </div>
        ) : shown.length === 0 ? (
          <div style={{ color: palette.inkSecondary, ...sizeStyle("body") }}>
            {uiText("onboarding.connectors.none")}
          </div>
        ) : (
          <ul
            aria-label={uiText("onboarding.connectors.search")}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))",
              gap: 10,
              margin: 0,
              padding: 0
            }}
          >
            {shown.map((connector) => (
              <ConnectorTile
                key={connector.id}
                mode={mode}
                connector={connector}
                connected={isConnectorInstalled(connector, state.servers)}
                connecting={state.connectingId === connector.id}
                disabled={state.connectingId !== null}
                onConnect={() => state.connect(connector)}
              />
            ))}
          </ul>
        )}
      </div>
      <SomethingElseRow mode={mode} actions={deps.mcp} addCustom={state.addCustom} />
    </>
  );
}
