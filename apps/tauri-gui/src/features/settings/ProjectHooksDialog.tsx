/**
 * What Claude Code's settings files declare, first because it may wait for approval, and the
 * project's `.mokun/hooks.json` as text (Swift `ProjectHooksEditorSheet`). Saving the text is the consent to run it; the imported hooks are
 * approved as shown (`ImportedClaudeHooks.tsx`).
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { DialogActions } from "../../ui/primitives/DialogActions.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsNote } from "./settings-controls.js";
import { ImportedClaudeHooksSection } from "./ImportedClaudeHooks.js";
import type { ProjectHooksActions } from "./shell-security-port.js";
import {
  projectHooksTrustNote,
  type ImportedProjectHooks,
  type ProjectHooksPayload
} from "../../domain/project-hooks.js";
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

/** @provenance design */
const DIALOG_WIDTH = 720;

export interface ProjectHooksDialogProps {
  mode: ThemeMode;
  actions: Pick<ProjectHooksActions, "load" | "save" | "trustImported">;
  onClose: () => void;
}

interface HooksEditor {
  json: string;
  setJson: (json: string) => void;
  path: string;
  busy: "loading" | "saving" | null;
  /** What the file's trust or the last save says. */
  message: string | null;
  error: string | null;
  imported: ImportedProjectHooks | null;
  setImported: (imported: ImportedProjectHooks | null) => void;
  reload: () => Promise<void>;
  save: () => Promise<void>;
  insertTemplate: () => void;
}

function useHooksEditor({ load, save }: ProjectHooksDialogProps["actions"]): HooksEditor {
  const [json, setJson] = useState("");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState<HooksEditor["busy"]>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportedProjectHooks | null>(null);
  const live = useRef(true);

  const run = useCallback(
    async (
      kind: NonNullable<HooksEditor["busy"]>,
      call: () => Promise<ProjectHooksPayload>,
      messageOf: (payload: ProjectHooksPayload) => string | null
    ): Promise<void> => {
      setBusy(kind);
      setError(null);
      setMessage(null);
      try {
        const payload = await call();
        if (!live.current) return;
        setJson(payload.json);
        setPath(payload.path);
        setMessage(messageOf(payload));
        setImported(payload.imported ?? null);
      } catch (err) {
        if (live.current) setError(unknownErrorMessage(err));
      } finally {
        if (live.current) setBusy(null);
      }
    },
    []
  );
  const reload = useCallback(() => run("loading", load, projectHooksTrustNote), [run, load]);
  useEffect(() => {
    live.current = true;
    void reload();
    return () => {
      live.current = false;
    };
  }, [reload]);

  return {
    json,
    setJson,
    path,
    busy,
    message,
    error,
    imported,
    setImported,
    reload,
    save: () =>
      run(
        "saving",
        () => save(json),
        (payload) =>
          payload.trust?.state === "trusted"
            ? uiText("settings.hooks.savedApproved")
            : uiText("settings.hooks.saved")
      ),
    insertTemplate: () => {
      setJson(PROJECT_HOOKS_TEMPLATE);
      setMessage(null);
      setError(null);
    }
  };
}

interface ImportedApproval {
  approving: boolean;
  message: string | null;
  error: string | null;
  approve: () => Promise<void>;
  clear: () => void;
}

/** Approves the imported hooks exactly as shown, by their hash. */
function useImportedApproval(
  { load, trustImported }: ProjectHooksDialogProps["actions"],
  { imported, setImported }: Pick<HooksEditor, "imported" | "setImported">
): ImportedApproval {
  const [approving, setApproving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clear = (): void => {
    setMessage(null);
    setError(null);
  };
  const approve = async (): Promise<void> => {
    const hooksHash = imported?.trust?.hooksHash;
    if (!hooksHash) return;
    setApproving(true);
    clear();
    try {
      const payload = await trustImported(hooksHash);
      setImported(payload.imported ?? null);
      if (payload.imported?.trust?.state === "trusted") {
        setMessage(uiText("settings.hooks.importedApproved"));
      }
    } catch (err) {
      setError(unknownErrorMessage(err));
      // The source files may have changed since they were shown: show what is on
      // disk now — only the imported block, so unsaved editor text stays.
      const fresh = await load().catch(() => null);
      if (fresh) setImported(fresh.imported ?? null);
    } finally {
      setApproving(false);
    }
  };
  return { approving, message, error, approve, clear };
}

function EditorHeader({
  mode,
  editor,
  locked,
  onReload
}: {
  mode: ThemeMode;
  editor: HooksEditor;
  locked: boolean;
  onReload: () => void;
}): JSX.Element {
  const path = editor.path || ".mokun/hooks.json";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          ...sizeStyle("caption"),
          color: paletteFor(mode).inkMuted,
          overflow: "hidden",
          whiteSpace: "nowrap"
        }}
        title={path}
      >
        <PhosphorGlyph id="file-text" size={iconSizes.caption} />
        <StartEllipsisText>{path}</StartEllipsisText>
      </span>
      <SettingsButton mode={mode} disabled={locked} onClick={onReload}>
        <PhosphorGlyph id="arrow-clockwise" size={iconSizes.caption} />
        {uiAction("page.reload").label}
      </SettingsButton>
      <SettingsButton
        mode={mode}
        disabled={locked || editor.json.trim().length === 0}
        onClick={() => void editor.save()}
      >
        <PhosphorGlyph id="download-simple" size={iconSizes.caption} />
        {editor.busy === "saving" ? uiText("settings.hooks.saving") : uiText("settings.hooks.save")}
      </SettingsButton>
    </div>
  );
}

function EditorFooter({ mode, editor }: { mode: ThemeMode; editor: HooksEditor }): JSX.Element {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <SettingsButton mode={mode} disabled={editor.busy !== null} onClick={editor.insertTemplate}>
        <PhosphorGlyph id="plus-circle" size={iconSizes.caption} />
        {uiText("settings.hooks.insertTemplate")}
      </SettingsButton>
      <span style={{ flex: 1 }} />
      {editor.busy === "loading" ? <Spinner size="mini" /> : null}
      {editor.message !== null ? (
        <span role="status" style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>
          {editor.message}
        </span>
      ) : null}
      {editor.error !== null ? <InlineError mode={mode}>{editor.error}</InlineError> : null}
    </div>
  );
}

export function ProjectHooksDialog({
  mode,
  actions,
  onClose
}: ProjectHooksDialogProps): JSX.Element {
  const editor = useHooksEditor(actions);
  const approval = useImportedApproval(actions, editor);
  return (
    <Dialog
      mode={mode}
      title={uiText("settings.hooks.title")}
      width={DIALOG_WIDTH}
      onClose={onClose}
      footer={
        <DialogActions>
          <Button mode={mode} onClick={onClose}>
            {uiText("shellSecurity.hooks.done")}
          </Button>
        </DialogActions>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {editor.imported !== null ? (
          <ImportedClaudeHooksSection
            mode={mode}
            imported={editor.imported}
            approving={approval.approving}
            disabled={editor.busy !== null}
            message={approval.message}
            error={approval.error}
            onApprove={() => void approval.approve()}
          />
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <EditorHeader
            mode={mode}
            editor={editor}
            locked={editor.busy !== null || approval.approving}
            onReload={() => {
              approval.clear();
              void editor.reload();
            }}
          />
          <TextArea
            mode={mode}
            fluid
            mono
            aria-label={uiText("settings.hooks.jsonLabel")}
            value={editor.json}
            disabled={editor.busy === "loading"}
            onChange={(event) => editor.setJson(event.target.value)}
            spellCheck={false}
            style={{ minHeight: 220, ...sizeStyle("caption") }}
          />
          <EditorFooter mode={mode} editor={editor} />
        </div>
        <SettingsNote mode={mode}>{uiText("settings.hooks.note")}</SettingsNote>
      </div>
    </Dialog>
  );
}
