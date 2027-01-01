/**
 * "Hooks" of a code project (Swift `ProjectHooksRow`): every command that runs on its own at a point of
 * the agent's work, whoever declared it, with the way to take a skill's consent back and to edit the
 * project's own as JSON.
 */

import { useCallback, useEffect, useMemo, useState, type JSX, type ReactNode } from "react";
import {
  importedHooksTrustNote,
  ownHookEntries,
  projectHookEntries,
  projectHooksTrustNote,
  type ProjectHookEntry,
  type ProjectHooksPayload
} from "../../domain/project-hooks.js";
import type { SkillHookApprovalView } from "../../domain/settings-extras.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { fontStacks, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsDisclosureRow } from "./SettingsMarkedRow.js";
import { SettingsButton, SettingsNote } from "./settings-controls.js";
import { importedHooksNeedApproval } from "./ImportedClaudeHooks.js";
import { ProjectHooksDialog, type ProjectHooksDialogProps } from "./ProjectHooksDialog.js";
import type { ProjectHooksActions } from "./shell-security-port.js";

const CLAUDE_CODE = "Claude Code";

interface ProjectHooksState {
  payload: ProjectHooksPayload | null;
  approvals: SkillHookApprovalView[];
  revoking: string | null;
  failure: string | null;
  revoke: (skillId: string) => Promise<void>;
  /** The dialog's calls; each answer refreshes the row too. */
  editor: ProjectHooksDialogProps["actions"];
}

function useProjectHooks(actions: ProjectHooksActions): ProjectHooksState {
  const [payload, setPayload] = useState<ProjectHooksPayload | null>(null);
  const [approvals, setApprovals] = useState<SkillHookApprovalView[]>([]);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const failed = (error: unknown): void => {
      if (live) setFailure(unknownErrorMessage(error));
    };
    actions.load().then((next) => live && setPayload(next), failed);
    actions.loadSkillApprovals().then((next) => live && setApprovals(next), failed);
    return () => {
      live = false;
    };
  }, [actions]);

  const editor = useMemo(() => {
    const shown = (next: ProjectHooksPayload): ProjectHooksPayload => {
      setPayload(next);
      return next;
    };
    return {
      load: () => actions.load().then(shown),
      save: (json: string) => actions.save(json).then(shown),
      trustImported: (hooksHash: string) => actions.trustImported(hooksHash).then(shown)
    };
  }, [actions]);

  const revoke = useCallback(
    async (skillId: string): Promise<void> => {
      setRevoking(skillId);
      try {
        await actions.revokeSkillApproval(skillId);
        setApprovals(await actions.loadSkillApprovals());
        setFailure(null);
      } catch (error) {
        setFailure(unknownErrorMessage(error));
      } finally {
        setRevoking(null);
      }
    },
    [actions]
  );

  return { payload, approvals, revoking, failure, revoke, editor };
}

function HookLine({
  mode,
  origin,
  children,
  trailing
}: {
  mode: ThemeMode;
  /** Who declared it. */
  origin: string;
  children: ReactNode;
  trailing?: ReactNode;
}): JSX.Element {
  return (
    <div role="listitem" style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        {children}
      </div>
      <span style={{ ...sizeStyle("bodySmall"), color: paletteFor(mode).inkMuted }}>{origin}</span>
      {trailing}
    </div>
  );
}

function CommandHook({
  mode,
  hook,
  active
}: {
  mode: ThemeMode;
  hook: ProjectHookEntry;
  active: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
      <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>{hook.moment}</span>
      <span
        title={hook.command}
        style={{
          fontFamily: fontStacks.mono,
          ...sizeStyle("monoCaption"),
          color: active ? palette.ink : palette.inkMuted,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {hook.command}
      </span>
    </>
  );
}

function revokeRequest(skillId: string, onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "skill.hookApproval.revoke",
    title: uiText("settings.skillHooks.revokeConfirmTitle", { skill: skillId }),
    message: uiText("settings.skillHooks.revokeConfirmMessage"),
    confirmLabel: uiText("settings.skillHooks.revoke"),
    onConfirm
  };
}

function HookList({
  mode,
  project,
  projectActive,
  approvals,
  imported,
  importedActive,
  revoking,
  onRevoke
}: {
  mode: ThemeMode;
  project: readonly ProjectHookEntry[];
  projectActive: boolean;
  approvals: readonly SkillHookApprovalView[];
  imported: readonly ProjectHookEntry[];
  importedActive: boolean;
  revoking: boolean;
  onRevoke: (skillId: string) => void;
}): JSX.Element {
  return (
    <div
      role="list"
      aria-label={uiText("shellSecurity.hooks.title")}
      style={{ display: "flex", flexDirection: "column", gap: 8 }}
    >
      {project.map((hook, index) => (
        <HookLine
          key={`project-${index}`}
          mode={mode}
          origin={uiText("shellSecurity.hooks.project")}
        >
          <CommandHook mode={mode} hook={hook} active={projectActive} />
        </HookLine>
      ))}
      {approvals.map((approval) => (
        <HookLine
          key={`skill-${approval.skillId}`}
          mode={mode}
          origin={uiText("shellSecurity.hooks.skill")}
          trailing={
            <ToolbarButton
              mode={mode}
              glyph="x"
              label={uiText("shellSecurity.hooks.stopSkill")}
              disabled={revoking}
              onClick={() => onRevoke(approval.skillId)}
            />
          }
        >
          <span
            title={approval.sourceDir ?? approval.skillId}
            style={{ ...sizeStyle("bodySmall", "medium"), color: paletteFor(mode).ink }}
          >
            {approval.skillId}
          </span>
        </HookLine>
      ))}
      {imported.map((hook, index) => (
        <HookLine key={`imported-${index}`} mode={mode} origin={CLAUDE_CODE}>
          <CommandHook mode={mode} hook={hook} active={importedActive} />
        </HookLine>
      ))}
    </div>
  );
}

export function ProjectHooksRow({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: ProjectHooksActions;
}): JSX.Element {
  const { payload, approvals, revoking, failure, revoke, editor } = useProjectHooks(actions);
  const confirm = useConfirmAlert(mode);
  const [editing, setEditing] = useState(false);
  const project = ownHookEntries(payload);
  const imported = projectHookEntries(payload?.imported?.json ?? "");
  const projectActive = payload?.trust?.state === "trusted";
  const importedActive = payload?.imported?.trust?.state === "trusted";
  const active =
    (projectActive ? project.length : 0) +
    (importedActive ? imported.length : 0) +
    approvals.length;
  // Why listed hooks do not run; the dialog is where they are approved.
  const notes = [
    payload && project.length > 0 ? projectHooksTrustNote(payload) : null,
    payload?.imported && imported.length > 0 ? importedHooksTrustNote(payload.imported) : null,
    payload?.imported?.skipped.length
      ? uiText("shellSecurity.hooks.skipped", { names: payload.imported.skipped.join(", ") })
      : null
  ].filter((note): note is string => note !== null);
  const title = uiText("shellSecurity.hooks.title");
  const waiting = payload?.imported ? importedHooksNeedApproval(payload.imported) : false;
  const activeText = active > 0 ? uiText("shellSecurity.hooks.active", { count: active }) : null;
  // Waiting for the user comes before what already runs.
  const summary = waiting ? uiText("settings.importedHooks.notApproved") : activeText;
  return (
    <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      <SettingsDisclosureRow mode={mode} title={title} value={summary}>
        {project.length + approvals.length + imported.length > 0 ? (
          <HookList
            mode={mode}
            project={project}
            projectActive={projectActive}
            approvals={approvals}
            imported={imported}
            importedActive={importedActive}
            revoking={revoking !== null}
            onRevoke={(skillId) => confirm.ask(revokeRequest(skillId, () => void revoke(skillId)))}
          />
        ) : null}
        {notes.map((note) => (
          <SettingsNote key={note} mode={mode}>
            {note}
          </SettingsNote>
        ))}
        {failure !== null ? (
          <InlineError mode={mode} size="body">
            {failure}
          </InlineError>
        ) : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {waiting ? (
            <SettingsButton mode={mode} variant="primary" onClick={() => setEditing(true)}>
              {uiText("shellSecurity.hooks.review")}
            </SettingsButton>
          ) : null}
          <SettingsButton mode={mode} onClick={() => setEditing(true)}>
            {uiText("shellSecurity.hooks.editJson")}
          </SettingsButton>
        </div>
      </SettingsDisclosureRow>
      {editing ? (
        <ProjectHooksDialog mode={mode} actions={editor} onClose={() => setEditing(false)} />
      ) : null}
      {confirm.element}
    </div>
  );
}
