/**
 * "Hooks" of a code project (Swift `ProjectHooksPage`): every command that runs on its own at a point
 * of the agent's work, under the file, plugin or skill that declares it. Here the user allows what is
 * new and switches single hooks, or all, off.
 */

import { useCallback, useEffect, useMemo, useState, type JSX } from "react";
import {
  canSwitchHooks,
  hookMoment,
  hookSourceNote,
  hookSourceTitle,
  type ProjectHook,
  type ProjectHooksPayload,
  type ProjectHookSource
} from "../../domain/project-hooks.js";
import type { SkillHookApprovalView } from "../../domain/settings-extras.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  fontStacks,
  opacity,
  paletteFor,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { abbreviateHome } from "../project-home/project-home-model.js";
import { ProjectHooksDialog } from "./ProjectHooksDialog.js";
import { SettingsButton, SettingsNote, SettingsToggleRow } from "./settings-controls.js";

export interface ProjectHooksActions {
  load: () => Promise<ProjectHooksPayload>;
  save: (json: string) => Promise<ProjectHooksPayload>;
  /** Allows the hooks of one source exactly as shown; rejects when they changed since. */
  allow: (sourceId: string, hash: string) => Promise<ProjectHooksPayload>;
  /** Switches one hook, or every hook of the project when `hookId` is null. */
  turn: (hookId: string | null, on: boolean) => Promise<ProjectHooksPayload>;
  loadSkillApprovals: () => Promise<SkillHookApprovalView[]>;
  revokeSkillApproval: (skillId: string) => Promise<boolean>;
}

interface ProjectHooksState {
  payload: ProjectHooksPayload | null;
  setPayload: (payload: ProjectHooksPayload) => void;
  approvals: SkillHookApprovalView[];
  /** An answer is on its way. */
  busy: boolean;
  failure: string | null;
  answer: (call: () => Promise<ProjectHooksPayload>) => Promise<void>;
  revoke: (skillId: string) => Promise<void>;
}

function useProjectHooks(actions: ProjectHooksActions): ProjectHooksState {
  const [payload, setPayload] = useState<ProjectHooksPayload | null>(null);
  const [approvals, setApprovals] = useState<SkillHookApprovalView[]>([]);
  const [busy, setBusy] = useState(false);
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

  const attempt = useCallback(async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
      return true;
    } catch (error) {
      setFailure(unknownErrorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const answer = useCallback(
    async (call: () => Promise<ProjectHooksPayload>): Promise<void> => {
      if (await attempt(async () => setPayload(await call()))) return;
      // The files may have changed since they were shown: show what is on disk now.
      const fresh = await actions.load().catch(() => null);
      if (fresh) setPayload(fresh);
    },
    [actions, attempt]
  );
  const revoke = useCallback(
    async (skillId: string): Promise<void> => {
      await attempt(async () => {
        await actions.revokeSkillApproval(skillId);
        setApprovals(await actions.loadSkillApprovals());
      });
    },
    [actions, attempt]
  );
  return { payload, setPayload, approvals, busy, failure, answer, revoke };
}

function HookRow({
  mode,
  hook,
  source,
  projectOn,
  busy,
  onTurn
}: {
  mode: ThemeMode;
  hook: ProjectHook;
  source: ProjectHookSource;
  projectOn: boolean;
  busy: boolean;
  onTurn: (on: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const allowed = source.state === "trusted";
  const runs = allowed && hook.on && (projectOn || !canSwitchHooks(source));
  const moment = hookMoment(hook.event);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, minHeight: controlSizes.row }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span
          title={hook.matcher}
          style={{
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {hook.matcher ? `${moment} · ${hook.matcher}` : moment}
        </span>
        <span
          title={hook.command}
          style={{
            fontFamily: fontStacks.mono,
            ...sizeStyle("monoCaption"),
            color: runs ? palette.ink : palette.inkMuted,
            userSelect: "text",
            // What waits for the user is shown whole.
            ...(allowed
              ? { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }
              : { overflowWrap: "anywhere" })
          }}
        >
          {hook.command}
        </span>
      </div>
      {/* Before the user allowed them nothing here runs, so no switch reads as on. */}
      {allowed && canSwitchHooks(source) ? (
        <span style={{ display: "inline-flex", opacity: projectOn ? 1 : opacity.dimmed }}>
          <Switch
            mode={mode}
            label={hook.command}
            checked={hook.on}
            disabled={!projectOn || busy}
            onToggle={() => onTurn(!hook.on)}
          />
        </span>
      ) : null}
    </div>
  );
}

function SkillRow({
  mode,
  approval,
  busy,
  onRevoke
}: {
  mode: ThemeMode;
  approval: SkillHookApprovalView;
  busy: boolean;
  onRevoke: () => void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: controlSizes.row }}>
      <span
        title={approval.sourceDir ?? approval.skillId}
        style={{ flex: 1, minWidth: 0, ...sizeStyle("body"), color: paletteFor(mode).ink }}
      >
        {approval.skillId}
      </span>
      <ToolbarButton
        mode={mode}
        glyph="x"
        label={uiText("shellSecurity.hooks.stopSkill")}
        disabled={busy}
        onClick={onRevoke}
      />
    </div>
  );
}

/** The skills whose hooks the user allowed in this project; taking that back asks first. */
function SkillGroup({
  mode,
  approvals,
  busy,
  onRevoke
}: {
  mode: ThemeMode;
  approvals: SkillHookApprovalView[];
  busy: boolean;
  onRevoke: (skillId: string) => Promise<void>;
}): JSX.Element {
  const confirm = useConfirmAlert(mode);
  const ask = (skill: string): void =>
    confirm.ask({
      actionId: "skill.hookApproval.revoke",
      title: uiText("settings.skillHooks.revokeConfirmTitle", { skill }),
      message: uiText("settings.skillHooks.revokeConfirmMessage"),
      confirmLabel: uiText("settings.skillHooks.revoke"),
      onConfirm: () => void onRevoke(skill)
    });
  return (
    <>
      {/* A section without rows renders nothing. */}
      <SettingsPaneCard mode={mode} title={uiText("shellSecurity.hooks.skills")}>
        {approvals.map((approval) => (
          <SkillRow
            key={approval.skillId}
            mode={mode}
            approval={approval}
            busy={busy}
            onRevoke={() => ask(approval.skillId)}
          />
        ))}
      </SettingsPaneCard>
      {confirm.element}
    </>
  );
}

function EditRow({ mode, onEdit }: { mode: ThemeMode; onEdit: () => void }): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", minHeight: controlSizes.row }}>
      <SettingsButton mode={mode} onClick={onEdit}>
        {uiText("shellSecurity.hooks.editJson")}
      </SettingsButton>
    </div>
  );
}

/** What one file or plugin declares; the project's own file is edited from here. */
function SourceGroup({
  mode,
  source,
  projectOn,
  homeDir,
  busy,
  editRow,
  onAllow,
  onTurn
}: {
  mode: ThemeMode;
  source: ProjectHookSource;
  projectOn: boolean;
  homeDir: string | undefined;
  busy: boolean;
  editRow: JSX.Element;
  onAllow: (hash: string) => void;
  onTurn: (hookId: string, on: boolean) => void;
}): JSX.Element {
  const { kind, path, hash, hooks } = source;
  const note = hookSourceNote(source);
  return (
    <SettingsPaneCard
      mode={mode}
      title={hookSourceTitle(source)}
      {...(kind === "project" ? {} : { subtitle: abbreviateHome(path, homeDir ?? "") })}
      accessory={
        hash ? (
          <SettingsButton
            mode={mode}
            variant="primary"
            disabled={busy}
            onClick={() => onAllow(hash)}
          >
            {uiText("shellSecurity.hooks.allow")}
          </SettingsButton>
        ) : undefined
      }
    >
      {note ? (
        <span style={{ ...sizeStyle("bodySmall"), color: paletteFor(mode).warning }}>{note}</span>
      ) : null}
      {hooks.map((hook) => (
        <HookRow
          key={hook.id}
          mode={mode}
          hook={hook}
          source={source}
          projectOn={projectOn}
          busy={busy}
          onTurn={(on) => onTurn(hook.id, on)}
        />
      ))}
      {kind === "project" ? editRow : null}
    </SettingsPaneCard>
  );
}

export interface ProjectHooksPageProps {
  mode: ThemeMode;
  actions: ProjectHooksActions;
  homeDir: string | undefined;
}

export function ProjectHooksPage({ mode, actions, homeDir }: ProjectHooksPageProps): JSX.Element {
  const state = useProjectHooks(actions);
  const { payload, setPayload, approvals, busy, failure } = state;
  const [editing, setEditing] = useState(false);
  const editor = useMemo(
    () => ({
      load: actions.load,
      save: async (json: string) => {
        const saved = await actions.save(json);
        setPayload(saved);
        return saved;
      }
    }),
    [actions, setPayload]
  );
  const turn = (hookId: string | null, on: boolean): void =>
    void state.answer(() => actions.turn(hookId, on));
  const editRow = <EditRow mode={mode} onEdit={() => setEditing(true)} />;
  return (
    <>
      {payload ? (
        <>
          <SettingsPaneCard mode={mode} title={uiText("shellSecurity.hooks.title")}>
            <SettingsToggleRow
              mode={mode}
              label={uiText("shellSecurity.hooks.runAll")}
              detail={uiText("shellSecurity.hooks.runAllDetail")}
              checked={payload.enabled}
              disabled={busy}
              onChange={(on) => turn(null, on)}
            />
          </SettingsPaneCard>
          {/* The project's own group stays without hooks: it is where the first one is written. */}
          {payload.sources.some(({ kind }) => kind === "project") ? null : (
            <SettingsPaneCard mode={mode} title={uiText("shellSecurity.hooks.project")}>
              {editRow}
            </SettingsPaneCard>
          )}
          {payload.sources.map((source) => (
            <SourceGroup
              key={source.id}
              mode={mode}
              source={source}
              projectOn={payload.enabled}
              homeDir={homeDir}
              busy={busy}
              editRow={editRow}
              onAllow={(hash) => void state.answer(() => actions.allow(source.id, hash))}
              onTurn={turn}
            />
          ))}
          <SkillGroup mode={mode} approvals={approvals} busy={busy} onRevoke={state.revoke} />
          {payload.skipped.length > 0 ? (
            <SettingsNote mode={mode}>
              {uiText("shellSecurity.hooks.skipped", { names: payload.skipped.join(", ") })}
            </SettingsNote>
          ) : null}
        </>
      ) : failure === null ? (
        <Spinner size="mini" />
      ) : null}
      {failure !== null ? (
        <InlineError mode={mode} size="body">
          {failure}
        </InlineError>
      ) : null}
      {editing ? (
        <ProjectHooksDialog mode={mode} actions={editor} onClose={() => setEditing(false)} />
      ) : null}
    </>
  );
}
