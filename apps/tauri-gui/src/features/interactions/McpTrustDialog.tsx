/**
 * Project MCP trust dialog: trust, block, or defer a workspace-defined
 * server. Trusting requires explicit risk acknowledgment; nothing proceeds
 * without it. A pending server missing detail fields still renders (with
 * placeholders) — dropping it would fail open on a trust decision.
 * Reference: `McpProjectTrustDialogView.swift` — a sheet on the Mac too, so
 * it stays modal (on the shared `Dialog`) while permission and user-input
 * asks render inline in the composer.
 */

import type { JSX } from "react";
import { useState } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { platformCopy, type DesktopPlatform } from "../../domain/capabilities.js";
import { isRecord } from "../../domain/is-record.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface PendingMcpServer {
  name: string;
  transportLabel: string;
  commandSummary: string;
  sourceKindLabel: string;
  sourcePath: string;
  /** A global server of this name launches differently and keeps running until this one is trusted. */
  replacesGlobal: boolean;
  /** Named like a built-in server: it can only be blocked, never trusted. */
  reservedName: boolean;
  /** Sent back on trust so only the reviewed launch is approved; without it trust stays off. */
  launchDigest: string | null;
  /** Tools whose declaration changed since the user allowed the server; empty for a not-yet-trusted server. */
  toolSurfaceChanged: string[];
}

function explanationOf(server: PendingMcpServer): string {
  if (server.toolSurfaceChanged.length > 0) {
    return uiText("interactions.mcpTrust.explanationChanged");
  }
  if (server.reservedName) {
    return uiText("interactions.mcpTrust.explanationReserved");
  }
  if (server.replacesGlobal) {
    return uiText("interactions.mcpTrust.explanationReplacesGlobal");
  }
  return uiText("interactions.mcpTrust.explanationDefault");
}

function transportLabelOf(transport: unknown): string {
  if (transport === "stdio") return uiText("interactions.mcpTrust.transportLocal");
  if (transport === "streamable-http" || transport === "sse")
    return uiText("interactions.mcpTrust.transportRemote");
  return uiText("interactions.mcpTrust.transportUnknown");
}

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Reads one runtime `PendingMcpServerWire` entry (`server` nested, shape pinned
 * by `contracts/mcp-pending-trust-wire.json`). Lenient: the name is required,
 * everything else degrades to placeholders.
 */
export function readPendingMcpServer(value: unknown): PendingMcpServer | null {
  if (!isRecord(value) || !isRecord(value.server)) return null;
  const server = value.server;
  const name = nonEmpty(server.name);
  if (!name) return null;
  return {
    name,
    transportLabel: transportLabelOf(server.transport),
    commandSummary:
      nonEmpty(value.commandSummary) ??
      nonEmpty(server.command) ??
      nonEmpty(server.url) ??
      uiText("interactions.mcpTrust.detailsUnavailable"),
    sourceKindLabel:
      value.sourceKind === "fragment"
        ? uiText("interactions.mcpTrust.sourceFragment")
        : uiText("interactions.mcpTrust.sourceProjectConfig"),
    sourcePath: nonEmpty(value.sourcePath) ?? uiText("interactions.mcpTrust.unknownLocation"),
    replacesGlobal: value.replacesGlobal === true,
    reservedName: value.reservedName === true,
    launchDigest: nonEmpty(value.launchDigest),
    toolSurfaceChanged: Array.isArray(value.toolSurfaceChanged)
      ? value.toolSurfaceChanged.flatMap((tool) => nonEmpty(tool) ?? [])
      : []
  };
}

export interface McpTrustDialogProps {
  mode: ThemeMode;
  server: PendingMcpServer;
  busy: boolean;
  error: string | null;
  onTrust: () => void;
  onBlock: () => void;
  /** Snooze this server for the session (Swift Not Now). */
  onNotNow: () => void;
  /** Close without a verdict (×, Escape, scrim) — the server stays queued. */
  onClose: () => void;
  /** Names the machine in the acknowledgement; macOS when omitted. */
  platform?: DesktopPlatform;
}

function DetailSection({
  mode,
  glyph,
  label,
  children
}: {
  mode: ThemeMode;
  glyph: string;
  label: string;
  children: JSX.Element;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          ...sizeStyle("caption", "semibold"),
          color: palette.inkMuted
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.caption} />
        {label}
      </span>
      {children}
    </div>
  );
}

function McpTrustBody({
  mode,
  server,
  busy,
  error,
  acknowledged,
  platform,
  onToggleAcknowledged
}: {
  mode: ThemeMode;
  server: PendingMcpServer;
  busy: boolean;
  error: string | null;
  acknowledged: boolean;
  platform: DesktopPlatform;
  onToggleAcknowledged: () => void;
}): JSX.Element {
  const device = platformCopy(platform).myDevice;
  const palette = paletteFor(mode);
  const changedTools = server.toolSurfaceChanged;
  const changed = changedTools.length > 0;
  return (
    <div
      aria-label={uiText(
        changed ? "interactions.mcpTrust.dialogLabelChanged" : "interactions.mcpTrust.dialogLabel",
        { name: server.name }
      )}
      style={{ display: "flex", flexDirection: "column", gap: 14 }}
    >
      <p style={{ margin: 0, ...roleStyle("bodySmall", "inherit"), color: palette.inkSecondary }}>
        {explanationOf(server)}
      </p>
      <DetailSection
        mode={mode}
        glyph="terminal"
        label={changed ? uiText("interactions.mcpTrust.changedTools") : server.transportLabel}
      >
        <div
          data-selectable=""
          style={{
            padding: 10,
            borderRadius: radii.row,
            background: withAlpha(palette.panelMuted, 0.65),
            fontFamily: fontStacks.mono,
            ...sizeStyle("monoCaption"),
            color: palette.ink,
            overflowWrap: "anywhere"
          }}
        >
          {changed ? changedTools.join(", ") : server.commandSummary}
        </div>
      </DetailSection>
      {changed ? null : (
        <DetailSection mode={mode} glyph="file-text" label={server.sourceKindLabel}>
          <span
            data-selectable=""
            style={{
              ...sizeStyle("bodySmall"),
              color: palette.inkSecondary,
              overflowWrap: "anywhere"
            }}
          >
            {server.sourcePath}
          </span>
        </DetailSection>
      )}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 6,
          padding: 12,
          borderRadius: radii.control,
          background: withAlpha(palette.accent, 0.08)
        }}
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("caption", "semibold"),
            color: palette.accent
          }}
        >
          <PhosphorGlyph id="shield" size={iconSizes.caption} />
          {uiText("interactions.mcpTrust.security")}
        </span>
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {uiText("interactions.mcpTrust.securityNote")}
        </span>
      </div>
      {server.reservedName ? null : (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1, ...sizeStyle("bodySmall", "medium"), color: palette.ink }}>
            {uiText("interactions.mcpTrust.acknowledge", { device })}
          </span>
          <Switch
            mode={mode}
            size="small"
            checked={acknowledged}
            disabled={busy}
            label={uiText("interactions.mcpTrust.acknowledge", { device })}
            onToggle={onToggleAcknowledged}
          />
        </div>
      )}
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
    </div>
  );
}

export function McpTrustDialog({
  mode,
  server,
  busy,
  error,
  onTrust,
  onBlock,
  onNotNow,
  onClose,
  platform = "macos"
}: McpTrustDialogProps): JSX.Element {
  const [acknowledged, setAcknowledged] = useState(false);
  const changedTools = server.toolSurfaceChanged;
  const changed = changedTools.length > 0;
  return (
    <Dialog
      mode={mode}
      title={uiText(changed ? "interactions.mcpTrust.titleChanged" : "interactions.mcpTrust.title")}
      subtitle={server.name}
      glyph="shield"
      width={520}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <Button
            mode={mode}
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setAcknowledged(false);
              onBlock();
            }}
          >
            {uiText("interactions.mcpTrust.block")}
          </Button>
          <span style={{ flex: 1 }} />
          <Button mode={mode} variant="ghost" disabled={busy} onClick={onNotNow}>
            {uiText("interactions.mcpTrust.notNow")}
          </Button>
          {server.reservedName ? null : (
            <Button
              mode={mode}
              variant="primary"
              disabled={!acknowledged || busy || !server.launchDigest}
              onClick={onTrust}
            >
              {busy
                ? uiText("interactions.working")
                : uiText(
                    changed ? "interactions.mcpTrust.trustChanged" : "interactions.mcpTrust.trust"
                  )}
            </Button>
          )}
        </>
      }
    >
      <McpTrustBody
        mode={mode}
        server={server}
        busy={busy}
        error={error}
        acknowledged={acknowledged}
        platform={platform}
        onToggleAcknowledged={() => setAcknowledged((current) => !current)}
      />
    </Dialog>
  );
}
