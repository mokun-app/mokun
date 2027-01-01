/**
 * One question about every connector the open project wants to start: nothing
 * is ticked beforehand. A pending server missing detail fields still renders
 * (with placeholders) — dropping it would fail open on a trust decision.
 * Reference: `McpProjectTrustDialogView.swift` — a sheet on the Mac too, so
 * it stays modal (on the shared `Dialog`) while permission and user-input
 * asks render inline in the composer.
 */

import type { JSX } from "react";
import { useState } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  type ThemeMode,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { isRecord } from "../../domain/is-record.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface PendingMcpServer {
  name: string;
  commandSummary: string;
  sourcePath: string | null;
  /** A global server of this name launches differently and keeps running until this one is started. */
  replacesGlobal: boolean;
  /** Named like a built-in server: approving runs Mokun's own one in this project. */
  reservedName: boolean;
  /** Sent back on trust so only the reviewed launch is approved; without it the row cannot be ticked. */
  launchDigest: string | null;
  /** Tools whose declaration changed since the user allowed the server; empty for a not-yet-trusted server. */
  toolSurfaceChanged: string[];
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
    commandSummary:
      nonEmpty(value.commandSummary) ??
      nonEmpty(server.command) ??
      nonEmpty(server.url) ??
      uiText("interactions.mcpTrust.detailsUnavailable"),
    sourcePath: nonEmpty(value.sourcePath),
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
  servers: PendingMcpServer[];
  busy: boolean;
  error: string | null;
  onStart: (names: string[]) => void;
  onBlock: (names: string[]) => void;
  /** Close without a decision (Not now, ×, Escape, scrim): every server keeps waiting. */
  onClose: () => void;
}

function noteOf(server: PendingMcpServer): string | null {
  if (server.toolSurfaceChanged.length > 0) return uiText("interactions.mcpTrust.noteChanged");
  if (server.reservedName) return uiText("interactions.mcpTrust.noteBuiltIn");
  if (server.replacesGlobal) return uiText("interactions.mcpTrust.noteReplaces");
  return null;
}

/** Name, what it starts and, where there is something to know, one line about it. */
function ServerRow({
  mode,
  server,
  ticked,
  busy,
  onToggle
}: {
  mode: ThemeMode;
  server: PendingMcpServer;
  ticked: boolean;
  busy: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const note = noteOf(server);
  const changed = server.toolSurfaceChanged;
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <input
        type="checkbox"
        className="cx-checkbox"
        aria-label={server.name}
        checked={ticked}
        disabled={busy || !server.launchDigest}
        onChange={onToggle}
      />
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{server.name}</span>
        {note ? (
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>{note}</span>
        ) : null}
        {/* The repository's command never runs for a built-in name. */}
        {server.reservedName ? null : (
          <span
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("monoCaption"),
              color: palette.inkMuted,
              overflowWrap: "anywhere"
            }}
          >
            {changed.length > 0 ? changed.join(", ") : server.commandSummary}
          </span>
        )}
      </span>
    </label>
  );
}

/** The files that declare these servers, each once. */
function DeclaringFiles({
  mode,
  servers
}: {
  mode: ThemeMode;
  servers: readonly PendingMcpServer[];
}): JSX.Element {
  const paths = servers.flatMap((server) =>
    server.sourcePath && server.toolSurfaceChanged.length === 0 ? [server.sourcePath] : []
  );
  return (
    <>
      {[...new Set(paths)].sort().map((file) => (
        <span
          key={file}
          data-selectable=""
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("bodySmall"),
            color: paletteFor(mode).inkMuted,
            overflowWrap: "anywhere"
          }}
        >
          <PhosphorGlyph id="file-text" size={iconSizes.caption} />
          {file}
        </span>
      ))}
    </>
  );
}

function startLabel(busy: boolean, count: number): string {
  if (busy) return uiText("interactions.working");
  return count === 0
    ? uiText("interactions.mcpTrust.startNone")
    : uiText("interactions.mcpTrust.start", { count });
}

export function McpTrustDialog({
  mode,
  servers,
  busy,
  error,
  onStart,
  onBlock,
  onClose
}: McpTrustDialogProps): JSX.Element {
  const palette = paletteFor(mode);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const names = servers.map((server) => server.name);
  const chosen = names.filter((name) => ticked.has(name));
  const unticked = names.filter((name) => !ticked.has(name));
  const toggle = (name: string): void =>
    setTicked((current) => {
      const next = new Set(current);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  return (
    <Dialog
      mode={mode}
      title={uiText("interactions.mcpTrust.title")}
      glyph="shield"
      width={520}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <Button
            mode={mode}
            variant="secondary"
            disabled={busy || unticked.length === 0}
            onClick={() => onBlock(unticked)}
          >
            {uiText("interactions.mcpTrust.block")}
          </Button>
          <span style={{ flex: 1 }} />
          <Button mode={mode} variant="ghost" disabled={busy} onClick={onClose}>
            {uiText("interactions.mcpTrust.notNow")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={busy || chosen.length === 0}
            onClick={() => onStart(chosen)}
          >
            {startLabel(busy, chosen.length)}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <p style={{ margin: 0, ...roleStyle("bodySmall", "inherit"), color: palette.inkSecondary }}>
          {uiText("interactions.mcpTrust.explanation")}
        </p>
        {servers.map((server) => (
          <ServerRow
            key={server.name}
            mode={mode}
            server={server}
            ticked={ticked.has(server.name)}
            busy={busy}
            onToggle={() => toggle(server.name)}
          />
        ))}
        <DeclaringFiles mode={mode} servers={servers} />
        {error ? <InlineError mode={mode}>{error}</InlineError> : null}
      </div>
    </Dialog>
  );
}
