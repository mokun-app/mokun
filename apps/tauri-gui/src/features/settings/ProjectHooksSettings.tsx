/**
 * Project Hooks editor — Swift `SettingsView+Shell.projectHooksSection`.
 * Loads/saves `.mokun/hooks.json` through the canonical `getProjectHooks` /
 * `updateProjectHooks` IPC. The renderer edits JSON text only; path is display.
 * Claude Code hooks the runtime imports read-only are shown below the editor
 * and approved through `trustImportedHooks` (`ImportedClaudeHooks.tsx`).
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { useEffect, useState, type JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsNote } from "./settings-controls.js";
import { ImportedClaudeHooksSection } from "./ImportedClaudeHooks.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { StartEllipsisText } from "../../ui/primitives/StartEllipsisText.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextArea } from "../../ui/primitives/TextField.js";

export const PROJECT_HOOKS_TEMPLATE = `{
  "enabled": true,
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "shell_exec|shell_start",
        "hooks": [
          {
            "type": "command",
            "command": "node .mokun/hooks/block-dangerous-shell.js",
            "timeoutMs": 10000
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "workspace_write|workspace_edit|workspace_replace|workspace_create",
        "hooks": [
          {
            "type": "command",
            "command": "npm run format --silent",
            "timeoutMs": 30000
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "printf '{\\"systemMessage\\":\\"Task finished\\"}'"
          }
        ]
      }
    ]
  }
}
`;

export const PROJECT_HOOKS_TRUST_STATES = ["inactive", "untrusted", "changed", "trusted"] as const;
export type ProjectHooksTrustState = (typeof PROJECT_HOOKS_TRUST_STATES)[number];

export interface ProjectHooksTrust {
  state: ProjectHooksTrustState;
  /** Hash of the config the user would approve (`trustImportedHooks` echoes it). */
  hooksHash?: string;
}

/** Claude Code hooks, imported read-only and translated to Mokun tool names. */
export interface ImportedProjectHooks {
  sources: string[];
  json: string;
  trust?: ProjectHooksTrust;
}

export interface ProjectHooksPayload {
  path: string;
  json: string;
  /** Runtime consent state: hooks only run once the user saved exactly this file here. */
  trust?: ProjectHooksTrust;
  /** Absent when no Claude settings file declares hooks (and on older runtimes). */
  imported?: ImportedProjectHooks;
}

/** Consent note for a loaded config; null when nothing needs the user. */
export function projectHooksTrustNote(payload: ProjectHooksPayload): string | null {
  switch (payload.trust?.state) {
    case "untrusted":
      return uiText("settings.hooks.noteUntrusted");
    case "changed":
      return uiText("settings.hooks.noteChanged");
    default:
      return null;
  }
}

export interface ProjectHooksActions {
  load: () => Promise<ProjectHooksPayload>;
  save: (json: string) => Promise<ProjectHooksPayload>;
  /** Approve the imported Claude hooks exactly as shown; throws when they changed since. */
  trustImported: (hooksHash: string) => Promise<ProjectHooksPayload>;
}

export interface ProjectHooksSettingsProps {
  mode: ThemeMode;
  actions: ProjectHooksActions;
}

export function ProjectHooksSettings({ mode, actions }: ProjectHooksSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const [json, setJson] = useState("");
  const [path, setPath] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportedProjectHooks | null>(null);
  const [approving, setApproving] = useState(false);
  const [importedMessage, setImportedMessage] = useState<string | null>(null);
  const [importedError, setImportedError] = useState<string | null>(null);
  const load = actions.load;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void load()
      .then((payload) => {
        if (cancelled) return;
        setJson(payload.json);
        setPath(payload.path);
        setMessage(projectHooksTrustNote(payload));
        setImported(payload.imported ?? null);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(unknownErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const reload = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const payload = await actions.load();
      setJson(payload.json);
      setPath(payload.path);
      setMessage(projectHooksTrustNote(payload));
      setImported(payload.imported ?? null);
      setImportedMessage(null);
      setImportedError(null);
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const save = async (): Promise<void> => {
    if (json.trim().length === 0) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const payload = await actions.save(json);
      setJson(payload.json);
      setPath(payload.path);
      setMessage(
        payload.trust?.state === "trusted"
          ? uiText("settings.hooks.savedApproved")
          : uiText("settings.hooks.saved")
      );
      setImported(payload.imported ?? null);
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const approveImported = async (): Promise<void> => {
    const hooksHash = imported?.trust?.hooksHash;
    if (!hooksHash) return;
    setApproving(true);
    setImportedMessage(null);
    setImportedError(null);
    try {
      const payload = await actions.trustImported(hooksHash);
      setImported(payload.imported ?? null);
      setImportedMessage(
        payload.imported?.trust?.state === "trusted"
          ? uiText("settings.hooks.importedApproved")
          : null
      );
    } catch (err) {
      setImportedError(unknownErrorMessage(err));
      // The source files may have changed since they were shown: show what is on
      // disk now — only the imported block, so unsaved editor text stays.
      const fresh = await actions.load().catch(() => null);
      if (fresh) setImported(fresh.imported ?? null);
    } finally {
      setApproving(false);
    }
  };

  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("settings.hooks.title")}
      subtitle={uiText("settings.hooks.subtitle")}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              ...sizeStyle("caption"),
              color: palette.inkMuted,
              overflow: "hidden",
              whiteSpace: "nowrap"
            }}
            title={path || ".mokun/hooks.json"}
          >
            <PhosphorGlyph id="file-text" size={iconSizes.caption} />
            <StartEllipsisText>{path || ".mokun/hooks.json"}</StartEllipsisText>
          </span>
          <SettingsButton mode={mode} disabled={loading || approving} onClick={() => void reload()}>
            <PhosphorGlyph id="arrow-clockwise" size={iconSizes.caption} />
            {uiAction("page.reload").label}
          </SettingsButton>
          <SettingsButton
            mode={mode}
            disabled={saving || loading || approving || json.trim().length === 0}
            onClick={() => void save()}
          >
            <PhosphorGlyph id="download-simple" size={iconSizes.caption} />
            {saving ? uiText("settings.hooks.saving") : uiText("settings.hooks.save")}
          </SettingsButton>
        </div>

        <TextArea
          mode={mode}
          fluid
          mono
          aria-label={uiText("settings.hooks.jsonLabel")}
          value={json}
          disabled={loading}
          onChange={(event) => setJson(event.target.value)}
          spellCheck={false}
          style={{ minHeight: 220, ...sizeStyle("caption") }}
        />

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <SettingsButton
            mode={mode}
            disabled={loading || saving}
            onClick={() => {
              setJson(PROJECT_HOOKS_TEMPLATE);
              setMessage(null);
              setError(null);
            }}
          >
            <PhosphorGlyph id="plus-circle" size={iconSizes.caption} />
            {uiText("settings.hooks.insertTemplate")}
          </SettingsButton>
          <span style={{ flex: 1 }} />
          {loading ? <Spinner size="mini" /> : null}
          {message !== null ? (
            <span role="status" style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {message}
            </span>
          ) : null}
          {error !== null ? <InlineError mode={mode}>{error}</InlineError> : null}
        </div>
      </div>

      <SettingsNote mode={mode}>{uiText("settings.hooks.note")}</SettingsNote>

      {imported !== null ? (
        <ImportedClaudeHooksSection
          mode={mode}
          imported={imported}
          approving={approving}
          disabled={loading || saving}
          message={importedMessage}
          error={importedError}
          onApprove={() => void approveImported()}
        />
      ) : null}
    </SettingsPaneCard>
  );
}
