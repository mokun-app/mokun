/**
 * One question about everything the open project wants to start, its connectors and its hooks:
 * nothing is ticked beforehand. Reference: `ProjectTrustDialogView.swift` — a sheet on the Mac
 * too, so it stays modal (on the shared `Dialog`) while permission and user-input asks render
 * inline in the composer.
 */

import type { JSX, ReactNode } from "react";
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
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { hookMoment, type ProjectHook } from "../../domain/project-hooks.js";
import {
  filterChoice,
  FOUND_KINDS,
  isEmptyChoice,
  type PendingMcpServer,
  type ProjectFound,
  type ProjectTrustChoice
} from "../../domain/project-trust.js";

export interface ProjectTrustDialogProps {
  mode: ThemeMode;
  /** The folder's name; null where the project has none of its own. */
  projectName: string | null;
  waiting: ProjectTrustChoice;
  found: ProjectFound;
  busy: boolean;
  error: string | null;
  onStart: (choice: ProjectTrustChoice) => void;
  onBlock: (choice: ProjectTrustChoice) => void;
  /** Close without a decision (Later, ×, Escape, scrim): everything keeps waiting. */
  onClose: () => void;
}

function noteOf(server: PendingMcpServer): string | null {
  if (server.toolSurfaceChanged.length > 0) return uiText("interactions.projectTrust.noteChanged");
  if (server.reservedName) return uiText("interactions.projectTrust.noteBuiltIn");
  if (server.replacesGlobal) return uiText("interactions.projectTrust.noteReplaces");
  return null;
}

/** What the server starts, or its tools that changed; the repository's command never runs for a built-in name. */
function startLineOf(server: PendingMcpServer): string | null {
  if (server.reservedName) return null;
  if (server.toolSurfaceChanged.length > 0) return server.toolSurfaceChanged.join(", ");
  return server.commandSummary ?? uiText("interactions.projectTrust.detailsUnavailable");
}

const hookTitle = ({ event, matcher }: ProjectHook): string =>
  matcher ? `${hookMoment(event)} · ${matcher}` : hookMoment(event);

/** What it is, what it starts and, where there is something to know, one line about it. */
function TrustRow(props: {
  mode: ThemeMode;
  title: string;
  note: string | null;
  command: string | null;
  ticked: boolean;
  disabled: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <input
        type="checkbox"
        className="cx-checkbox"
        aria-label={props.title}
        checked={props.ticked}
        disabled={props.disabled}
        onChange={props.onToggle}
      />
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{props.title}</span>
        {props.note ? (
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
            {props.note}
          </span>
        ) : null}
        {props.command ? (
          <span
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("monoCaption"),
              color: palette.inkMuted,
              overflowWrap: "anywhere"
            }}
          >
            {props.command}
          </span>
        ) : null}
      </span>
    </label>
  );
}

function Group(props: { mode: ThemeMode; title: string; children: ReactNode }): JSX.Element {
  return (
    <section aria-label={props.title} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h3
        style={{
          margin: 0,
          ...sizeStyle("bodySmall", "semibold"),
          color: paletteFor(props.mode).inkSecondary
        }}
      >
        {props.title}
      </h3>
      {props.children}
    </section>
  );
}

/** What is there already, each with its count; nothing when there is nothing. */
function FoundGroup({ mode, found }: { mode: ThemeMode; found: ProjectFound }): JSX.Element | null {
  const lines = FOUND_KINDS.flatMap((kind) =>
    found[kind] > 0
      ? [uiText(`interactions.projectTrust.found.${kind}`, { count: found[kind] })]
      : []
  );
  if (lines.length === 0) return null;
  return (
    <Group mode={mode} title={uiText("interactions.projectTrust.ready")}>
      <span style={{ ...sizeStyle("body"), color: paletteFor(mode).ink }}>{lines.join(" · ")}</span>
    </Group>
  );
}

/** The files that declare what waits, each once. */
function DeclaringFiles({
  mode,
  waiting
}: {
  mode: ThemeMode;
  waiting: ProjectTrustChoice;
}): JSX.Element {
  const servers = waiting.servers.flatMap((server) =>
    server.sourcePath && server.toolSurfaceChanged.length === 0 ? [server.sourcePath] : []
  );
  const paths = [...servers, ...waiting.hooks.map((source) => source.path)];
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

/** Which rows are ticked; a connector and a hook never share a key. */
function useTicks(waiting: ProjectTrustChoice) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const has = (kind: "server" | "hook", id: string): boolean => ticked.has(`${kind}:${id}`);
  const part = (wanted: boolean): ProjectTrustChoice =>
    filterChoice(
      waiting,
      ({ name }) => has("server", name) === wanted,
      ({ id }) => has("hook", id) === wanted
    );
  return {
    has,
    toggle: (kind: "server" | "hook", id: string): void =>
      setTicked((current) => {
        const next = new Set(current);
        const key = `${kind}:${id}`;
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    chosen: part(true),
    unticked: part(false)
  };
}

type Ticks = ReturnType<typeof useTicks>;

function WaitingGroups(props: {
  mode: ThemeMode;
  waiting: ProjectTrustChoice;
  ticks: Ticks;
  busy: boolean;
}): JSX.Element {
  const { mode, waiting, ticks, busy } = props;
  return (
    <>
      {waiting.servers.length > 0 ? (
        <Group mode={mode} title={uiText("interactions.projectTrust.connectors")}>
          {waiting.servers.map((server) => (
            <TrustRow
              key={server.name}
              mode={mode}
              title={server.name}
              note={noteOf(server)}
              command={startLineOf(server)}
              ticked={ticks.has("server", server.name)}
              disabled={busy || !server.launchDigest}
              onToggle={() => ticks.toggle("server", server.name)}
            />
          ))}
        </Group>
      ) : null}
      {waiting.hooks.length > 0 ? (
        <Group mode={mode} title={uiText("interactions.projectTrust.hooks")}>
          {waiting.hooks.flatMap((source) =>
            source.hooks.map((hook) => (
              <TrustRow
                key={hook.id}
                mode={mode}
                title={hookTitle(hook)}
                note={null}
                command={hook.command}
                ticked={ticks.has("hook", hook.id)}
                disabled={busy}
                onToggle={() => ticks.toggle("hook", hook.id)}
              />
            ))
          )}
        </Group>
      ) : null}
    </>
  );
}

export function ProjectTrustDialog(props: ProjectTrustDialogProps): JSX.Element {
  const { mode, projectName, waiting, busy, error } = props;
  const ticks = useTicks(waiting);
  return (
    <Dialog
      mode={mode}
      title={
        projectName === null
          ? uiText("interactions.projectTrust.title")
          : uiText("interactions.projectTrust.titleNamed", { name: projectName })
      }
      glyph="shield"
      width={520}
      onClose={props.onClose}
      dismissible={!busy}
      footer={
        <>
          <Button
            mode={mode}
            variant="secondary"
            disabled={busy || isEmptyChoice(ticks.unticked)}
            onClick={() => props.onBlock(ticks.unticked)}
          >
            {uiText("interactions.projectTrust.block")}
          </Button>
          <span style={{ flex: 1 }} />
          <Button mode={mode} variant="ghost" disabled={busy} onClick={props.onClose}>
            {uiText("interactions.projectTrust.later")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={busy || isEmptyChoice(ticks.chosen)}
            onClick={() => props.onStart(ticks.chosen)}
          >
            {uiText(busy ? "interactions.working" : "interactions.projectTrust.allow")}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <p
          style={{
            margin: 0,
            ...roleStyle("bodySmall", "inherit"),
            color: paletteFor(mode).inkSecondary
          }}
        >
          {uiText("interactions.projectTrust.explanation")}
        </p>
        <WaitingGroups mode={mode} waiting={waiting} ticks={ticks} busy={busy} />
        <FoundGroup mode={mode} found={props.found} />
        <DeclaringFiles mode={mode} waiting={waiting} />
        {error ? <InlineError mode={mode}>{error}</InlineError> : null}
      </div>
    </Dialog>
  );
}
