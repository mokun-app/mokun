/**
 * MCP add panel (Swift `McpServerEditorPanel` add mode): paste a server URL,
 * an install command or link, or any supported server JSON, plus the Swift
 * `addGlobal` scope toggle (project by default).
 * The onboarding's connectors step shows it bare; `McpPaneAddPanel` places it
 * on the Connectors page.
 */

import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import type { JSX } from "react";
import {
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { Switch } from "../../ui/primitives/Switch.js";
import type { McpProbeSummary } from "./mcp-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

/** What the runtime's paste reader takes besides JSON (`mcp/mcp-paste-text.ts`); technical, not translated. */
const PASTE_PLACEHOLDER = [
  "https://mcp.example.com/mcp",
  "claude mcp add my-server -- npx -y my-mcp-server",
  '{ "mcpServers": { … } }'
].join("\n");

export interface McpAddPanelProps {
  mode: ThemeMode;
  json: string;
  /** Swift `addGlobal` — false (project) by default. */
  global: boolean;
  /** Add in flight. */
  busy: boolean;
  error: string | null;
  onJsonChange: (json: string) => void;
  /** Absent → no scope switch: the panel saves with the scope `global` names. */
  onGlobalChange?: ((global: boolean) => void) | undefined;
  onAdd: () => void;
  onClose: () => void;
  /** "Test connection" (`probeMcpServer`); absent → no button. */
  onTest?: (() => void) | undefined;
  testing?: boolean;
  probe?: McpProbeSummary | null;
  /** "Open .mcpb…" (bundle install); absent → no button. */
  onOpenBundle?: (() => void) | undefined;
  openingBundle?: boolean;
}

export function McpAddPanel({
  mode,
  json,
  global,
  busy,
  error,
  onJsonChange,
  onGlobalChange,
  onAdd,
  onClose,
  onTest,
  testing = false,
  probe = null,
  onOpenBundle,
  openingBundle = false
}: McpAddPanelProps): JSX.Element {
  const palette = paletteFor(mode);
  const probeTone =
    probe?.tone === "ok"
      ? palette.success
      : probe?.tone === "attention"
        ? palette.warning
        : palette.danger;
  return (
    <div
      style={{
        padding: 14,
        borderRadius: radii.card,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        display: "flex",
        flexDirection: "column",
        gap: 10
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
            {uiText("mcp.add.title")}
          </div>
          <div style={{ ...sizeStyle("body"), color: palette.inkMuted, marginTop: 2 }}>
            {uiText("mcp.add.hint")}
          </div>
        </div>
        <button
          type="button"
          aria-label={uiText("mcp.add.close")}
          onClick={onClose}
          style={{ color: palette.inkSecondary }}
        >
          <span aria-hidden="true">
            <PhosphorGlyph id="x" size={iconSizes.inline} />
          </span>
        </button>
      </div>
      <TextArea
        mode={mode}
        fluid
        mono
        aria-label={uiText("mcp.add.jsonLabel")}
        value={json}
        rows={4}
        placeholder={PASTE_PLACEHOLDER}
        onChange={(event) => onJsonChange(event.target.value)}
      />
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {onOpenBundle ? (
          <Button
            mode={mode}
            variant="secondary"
            aria-label={uiText("mcpBundle.openLabel")}
            disabled={openingBundle || busy}
            onClick={onOpenBundle}
          >
            {uiText("mcpBundle.open")}
          </Button>
        ) : null}
        <Button
          mode={mode}
          variant="primary"
          aria-label={uiText("mcp.add.addLabel")}
          disabled={json.trim().length === 0 || busy}
          onClick={onAdd}
        >
          {uiText(busy ? "mcp.add.adding" : "mcp.add.add")}
        </Button>
        {onTest ? (
          <Button
            mode={mode}
            variant="secondary"
            aria-label={uiText("mcp.add.testLabel")}
            title={uiText("mcp.add.testTitle")}
            disabled={json.trim().length === 0 || testing}
            onClick={onTest}
          >
            {uiText(testing ? "mcp.add.testing" : "mcp.add.test")}
          </Button>
        ) : null}
        {/* Swift add-panel scope toggle (`addGlobal`): project by default. */}
        {onGlobalChange ? (
          <>
            <Switch
              mode={mode}
              checked={global}
              disabled={busy}
              label={uiText("mcp.add.globalToggle")}
              tone="accent"
              onToggle={() => onGlobalChange(!global)}
            />
            <span style={{ ...sizeStyle("body"), color: palette.inkMuted }}>
              {uiText(global ? "mcp.add.allWorkspaces" : "mcp.add.thisWorkspace")}
            </span>
          </>
        ) : null}
        {error ? (
          <InlineError mode={mode} size="body">
            {error}
          </InlineError>
        ) : null}
      </div>
      {probe ? (
        <div
          role="status"
          aria-label={uiText("mcp.add.resultLabel")}
          style={{
            padding: 10,
            borderRadius: radii.row,
            background: withAlpha(palette.panelMuted, 0.45),
            display: "flex",
            flexDirection: "column",
            gap: 4
          }}
        >
          <span style={{ ...sizeStyle("body", "semibold"), color: probeTone }}>
            {probe.headline}
          </span>
          {probe.lines.map((line, index) => (
            <span key={index} style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
              {line}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The panel as the Connectors page places it: inset in the pane, a divider below. */
export function McpPaneAddPanel(props: McpAddPanelProps): JSX.Element {
  return (
    <>
      <div style={{ margin: "10px 32px" }}>
        <McpAddPanel {...props} />
      </div>
      <Divider mode={props.mode} style={{ margin: "0 32px" }} />
    </>
  );
}
