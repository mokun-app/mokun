/** One plugin before it is installed, or what a newer version of it changes (Swift `ClaudePluginSheet`). */

import { Fragment, useState, type JSX, type ReactNode } from "react";
import {
  dotted,
  keepsHooksAllowed,
  PLUGIN_KINDS,
  pluginObstacle,
  replacedVersion,
  shortNameList,
  warningSubjects,
  warns,
  type PluginKind,
  type PluginPart,
  type PluginPreview
} from "../../domain/claude-plugins.js";
import { hookMoment } from "../../domain/project-hooks.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsCard } from "../../ui/primitives/SettingsPaneCard.js";
import {
  fontStacks,
  inkStyle,
  paletteFor,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SettingsDisclosureRow } from "../settings/SettingsMarkedRow.js";
import { SettingsToggleRow } from "../settings/settings-controls.js";
import type { ClaudePlugins, OpenedPlugin } from "./use-claude-plugins.js";

const namesOf = (parts: readonly PluginPart[], kind: PluginKind): string[] =>
  parts.filter((part) => part.kind === kind).map(({ name }) => name);

function Fact({
  mode,
  title,
  children
}: {
  mode: ThemeMode;
  title: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 16, ...sizeStyle("body") }}>
      <span style={{ width: 110, flexShrink: 0, color: paletteFor(mode).inkMuted }}>{title}</span>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: 4,
          overflowWrap: "anywhere",
          color: paletteFor(mode).ink
        }}
      >
        {children}
      </div>
    </div>
  );
}

function Command({ mode, children }: { mode: ThemeMode; children: string }): JSX.Element {
  return (
    <code
      style={{
        fontFamily: fontStacks.mono,
        ...sizeStyle("bodySmall"),
        color: paletteFor(mode).inkSecondary,
        overflowWrap: "anywhere",
        userSelect: "text"
      }}
    >
      {children}
    </code>
  );
}

/** Changed parts, each kind under its name; called, not mounted, so that none makes no empty row. */
function changedParts(
  mode: ThemeMode,
  title: string,
  parts: readonly PluginPart[]
): JSX.Element | null {
  const lines = PLUGIN_KINDS.filter((kind) => kind !== "hook").flatMap((kind) => {
    const names = namesOf(parts, kind);
    return names.length > 0
      ? [`${uiText(`skills.plugins.kind.${kind}`)}: ${shortNameList(names)}`]
      : [];
  });
  if (lines.length === 0) return null;
  return (
    <Fact mode={mode} title={title}>
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </Fact>
  );
}

function contentFacts(mode: ThemeMode, preview: PluginPreview): ReactNode {
  const servers = namesOf(preview.parts, "mcp");
  const signIn = warningSubjects(preview, "mcp_needs_sign_in");
  const muted = { color: paletteFor(mode).inkMuted };
  return (
    <>
      {(["skill", "command", "agent"] as const).map((kind) => {
        const names = namesOf(preview.parts, kind);
        return names.length > 0 ? (
          <Fact key={kind} mode={mode} title={uiText(`skills.plugins.kind.${kind}`)}>
            {shortNameList(names)}
          </Fact>
        ) : null;
      })}
      {servers.length > 0 ? (
        <Fact mode={mode} title={uiText("skills.plugins.kind.mcp")}>
          <span>{shortNameList(servers)}</span>
          <span style={muted}>{uiText("skills.plugins.mcpTrust")}</span>
          {signIn.length > 0 ? (
            <span style={muted}>
              {uiText("skills.plugins.mcpSignIn", { names: shortNameList(signIn) })}
            </span>
          ) : null}
        </Fact>
      ) : null}
    </>
  );
}

function changeFacts(mode: ThemeMode, preview: PluginPreview): ReactNode {
  const changes = replacedVersion(preview)?.changes;
  if (!changes) return contentFacts(mode, preview);
  return (
    <>
      {changedParts(mode, uiText("skills.plugins.new"), changes.added)}
      {changedParts(mode, uiText("skills.plugins.changed"), changes.changed)}
      {changedParts(mode, uiText("skills.plugins.removed"), changes.removed)}
    </>
  );
}

function HookCommands({
  mode,
  preview: { existing, hooks }
}: {
  mode: ThemeMode;
  preview: PluginPreview;
}): JSX.Element {
  return (
    <Fact mode={mode} title={uiText("skills.plugins.kind.hook")}>
      {existing?.changes?.hooksChanged ? (
        <span>{uiText("skills.plugins.hooksChanged")}</span>
      ) : null}
      {hooks.map((hook, index) => (
        <Fragment key={index}>
          {hooks[index - 1]?.event === hook.event ? null : <span>{hookMoment(hook.event)}</span>}
          <Command mode={mode}>{hook.command}</Command>
        </Fragment>
      ))}
    </Fact>
  );
}

function headings(preview: PluginPreview): { title: string; subtitle: string } {
  const { name, version, source } = preview;
  const before = replacedVersion(preview);
  const at = dotted(version, `${source.place} @ ${source.commit}`);
  if (!before) return { title: name, subtitle: at };
  return {
    title: version
      ? uiText("skills.plugins.updateTitleTo", { name, version })
      : uiText("skills.plugins.updateTitle", { name }),
    subtitle:
      before.version && version && before.version !== version
        ? dotted(`${before.version} → ${version}`, source.place)
        : at
  };
}

function PluginBody({
  mode,
  preview,
  allowHooks,
  onAllowHooks
}: {
  mode: ThemeMode;
  preview: PluginPreview;
  allowHooks: boolean;
  onAllowHooks: (allowed: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const files = warningSubjects(preview, "dangerous_pattern");
  return (
    <>
      {preview.description && !replacedVersion(preview) ? (
        <span style={inkStyle(palette.ink, "body")}>{preview.description}</span>
      ) : null}
      <SettingsCard mode={mode}>
        {changeFacts(mode, preview)}
        {preview.hooks.length > 0 ? <HookCommands mode={mode} preview={preview} /> : null}
        {preview.hooks.length > 0 ? (
          <SettingsToggleRow
            mode={mode}
            label={uiText("skills.plugins.allowHooks")}
            detail={uiText("skills.plugins.allowHooksText")}
            checked={allowHooks}
            onChange={onAllowHooks}
          />
        ) : null}
      </SettingsCard>
      {files.length > 0 ? (
        <SettingsCard mode={mode}>
          <SettingsDisclosureRow
            mode={mode}
            title={uiText("skills.plugins.files", { count: files.length })}
          >
            {files.map((file) => (
              <Command key={file} mode={mode}>
                {file}
              </Command>
            ))}
          </SettingsDisclosureRow>
        </SettingsCard>
      ) : null}
      {warns(preview, "shadowed_by_claude_code") ? (
        <span style={inkStyle(palette.inkMuted, "bodySmall")}>
          {uiText("skills.plugins.shadowed")}
        </span>
      ) : null}
    </>
  );
}

export function ClaudePluginDialog({
  mode,
  opened: { preview },
  model
}: {
  mode: ThemeMode;
  opened: OpenedPlugin;
  model: ClaudePlugins;
}): JSX.Element {
  const [allowHooks, setAllowHooks] = useState(() => keepsHooksAllowed(preview));
  const isUpdate = replacedVersion(preview) !== undefined;
  const isCurrent = preview.existing?.unchanged === true;
  const obstacle = pluginObstacle(preview);
  const problem = model.error ?? obstacle;
  const action = isCurrent ? "alreadyInstalled" : isUpdate ? "update" : "install";
  return (
    <Dialog
      mode={mode}
      {...headings(preview)}
      width={600}
      onClose={model.close}
      dismissible={!model.busy}
      footer={
        <>
          <Button mode={mode} disabled={model.busy} onClick={model.close}>
            {uiText(isUpdate ? "skills.plugins.notNow" : "skills.plugins.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={model.busy || isCurrent || obstacle !== null}
            onClick={() => model.install(allowHooks)}
          >
            {uiText(`skills.plugins.${action}`)}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <PluginBody
          mode={mode}
          preview={preview}
          allowHooks={allowHooks}
          onAllowHooks={setAllowHooks}
        />
        {problem ? <InlineError mode={mode}>{problem}</InlineError> : null}
      </div>
    </Dialog>
  );
}
