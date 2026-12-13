/**
 * Project Hooks → hooks imported read-only from Claude Code settings files
 * (Swift `ImportedClaudeHooksBlock` in `SettingsView+Shell.swift`). Layout
 * only: `ProjectHooksSettings` owns the `trustImportedHooks` flight. The user
 * approves exactly the config shown — its `trust.hooksHash` goes back as-is.
 */

import type { JSX } from "react";
import { Badge } from "../../ui/primitives/Badge.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsNote } from "./settings-controls.js";
import type { ImportedProjectHooks } from "./ProjectHooksSettings.js";
import { uiText } from "../../i18n/ui-text.js";
import { StartEllipsisText } from "../../ui/primitives/StartEllipsisText.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextArea } from "../../ui/primitives/TextField.js";

/** Approval is offered only for an unapproved config the runtime gave a hash for. */
export function importedHooksNeedApproval(imported: ImportedProjectHooks): boolean {
  const state = imported.trust?.state;
  return (state === "untrusted" || state === "changed") && Boolean(imported.trust?.hooksHash);
}

/** Consent note in the Project Hooks wording; null when nothing needs the user. */
export function importedHooksTrustNote(imported: ImportedProjectHooks): string | null {
  switch (imported.trust?.state) {
    case "untrusted":
      return uiText("settings.importedHooks.noteUntrusted");
    case "changed":
      return uiText("settings.importedHooks.noteChanged");
    default:
      return null;
  }
}

export interface ImportedClaudeHooksSectionProps {
  mode: ThemeMode;
  imported: ImportedProjectHooks;
  approving: boolean;
  /** Pane busy (loading / saving): approval waits. */
  disabled: boolean;
  message: string | null;
  error: string | null;
  onApprove: () => void;
}

function TrustBadge({
  mode,
  imported
}: {
  mode: ThemeMode;
  imported: ImportedProjectHooks;
}): JSX.Element {
  switch (imported.trust?.state) {
    case "trusted":
      return (
        <Badge mode={mode} tone="success">
          {uiText("settings.importedHooks.approved")}
        </Badge>
      );
    case "changed":
      return (
        <Badge mode={mode} tone="warning">
          {uiText("settings.importedHooks.changed")}
        </Badge>
      );
    case "untrusted":
      return (
        <Badge mode={mode} tone="warning">
          {uiText("settings.importedHooks.notApproved")}
        </Badge>
      );
    default:
      return <Badge mode={mode}>{uiText("settings.importedHooks.nothing")}</Badge>;
  }
}

export function ImportedClaudeHooksSection({
  mode,
  imported,
  approving,
  disabled,
  message,
  error,
  onApprove
}: ImportedClaudeHooksSectionProps): JSX.Element {
  const palette = paletteFor(mode);
  const note = importedHooksTrustNote(imported);
  return (
    <section
      aria-label={uiText("settings.importedHooks.title")}
      style={{ display: "flex", flexDirection: "column", gap: 8 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ flex: 1, ...sizeStyle("body", "semibold"), color: palette.ink }}>
          {uiText("settings.importedHooks.title")}
        </span>
        <TrustBadge mode={mode} imported={imported} />
      </div>

      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "flex",
          flexDirection: "column",
          gap: 2
        }}
      >
        {imported.sources.map((source) => (
          <li
            key={source}
            title={source}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              minWidth: 0,
              ...sizeStyle("caption"),
              color: palette.inkMuted,
              whiteSpace: "nowrap"
            }}
          >
            <PhosphorGlyph id="file-text" size={iconSizes.caption} />
            <StartEllipsisText>{source}</StartEllipsisText>
          </li>
        ))}
      </ul>

      <TextArea
        mode={mode}
        fluid
        mono
        aria-label={uiText("settings.importedHooks.jsonLabel")}
        value={imported.json}
        readOnly
        spellCheck={false}
        style={{
          minHeight: 120,
          background: palette.panelMuted,
          color: palette.inkSecondary,
          ...sizeStyle("caption")
        }}
      />

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {importedHooksNeedApproval(imported) ? (
          <SettingsButton
            mode={mode}
            disabled={approving || disabled}
            title={uiText("settings.importedHooks.approveHint")}
            onClick={onApprove}
          >
            <PhosphorGlyph id="shield-check" size={iconSizes.caption} />
            {approving
              ? uiText("settings.importedHooks.approving")
              : uiText("settings.importedHooks.approve")}
          </SettingsButton>
        ) : null}
        <span style={{ flex: 1 }} />
        {error !== null ? (
          <InlineError mode={mode}>{error}</InlineError>
        ) : message !== null ? (
          <span role="status" style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {message}
          </span>
        ) : note !== null ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{note}</span>
        ) : null}
      </div>

      <SettingsNote mode={mode}>{uiText("settings.importedHooks.note")}</SettingsNote>
    </section>
  );
}
