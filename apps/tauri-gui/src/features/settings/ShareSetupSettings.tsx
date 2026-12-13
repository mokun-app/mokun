/**
 * Settings → Backup → Share setup (Swift `ShareSetupSettingsSection`): export
 * skills, commands, agents, MCP servers (never their keys) and optionally hooks
 * as one `.mokun-setup` file, or import one after a preview. The runtime checks
 * secrets and decides item status; this pane asks the user and passes answers
 * back. `actions` is null without a desktop bridge (no native dialogs).
 */

import { useState, type JSX } from "react";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import {
  SettingsButton,
  SettingsNote,
  SettingsRow,
  SettingsToggleRow
} from "./settings-controls.js";
import {
  defaultSetupSelection,
  readActionError,
  readSecretFindings,
  readSetupCandidates,
  readSetupPreview,
  setupImportSummary,
  undecidedFindings,
  type SetupCandidates,
  type SetupPreview,
  type SetupSecretFinding,
  type SetupSelection
} from "../../domain/setup-share.js";
import { isRecord } from "../../domain/is-record.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

type Decision = "include" | "exclude";

export interface ShareSetupActions {
  listCandidates: () => Promise<unknown>;
  /** `exportSetupBundle` without a destination: the secret check only. */
  check: (selection: SetupSelection, decisions: Record<string, Decision>) => Promise<unknown>;
  /** Native save dialog → `exportSetupBundle` with the chosen destination. */
  exportToFile: (
    selection: SetupSelection,
    decisions: Record<string, Decision>
  ) => Promise<unknown>;
  /** Native picker → preview; the result carries `importGrantId`. Null = cancelled. */
  pickAndPreview: () => Promise<unknown>;
  importBundle: (
    grantId: string,
    digest: string,
    skip: string[],
    replace: string[]
  ) => Promise<unknown>;
}

export interface ShareSetupSettingsProps {
  mode: ThemeMode;
  actions: ShareSetupActions | null;
}

function toggle(list: readonly string[], key: string, on: boolean): string[] {
  return on ? [...new Set([...list, key])] : list.filter((entry) => entry !== key);
}

export function ShareSetupSettings({ mode, actions }: ShareSetupSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<SetupCandidates | null>(null);
  const [selection, setSelection] = useState<SetupSelection | null>(null);
  const [findings, setFindings] = useState<SetupSecretFinding[]>([]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [preview, setPreview] = useState<{ preview: SetupPreview; grantId: string } | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [replace, setReplace] = useState<string[]>([]);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await work();
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const beginExport = (): Promise<void> =>
    run(async () => {
      if (!actions) return;
      setPreview(null);
      const loaded = readSetupCandidates(await actions.listCandidates());
      setCandidates(loaded);
      setSelection(defaultSetupSelection(loaded));
      setFindings([]);
      setDecisions({});
    });

  const exportNow = (): Promise<void> =>
    run(async () => {
      if (!actions || !selection) return;
      const checked = await actions.check(selection, decisions);
      const failure = readActionError(checked, uiText("settings.share.checkFailed"));
      if (failure) throw new Error(failure);
      const found = readSecretFindings(checked);
      setFindings(found);
      if (undecidedFindings(found, decisions).length > 0) return; // the user decides first
      const written = await actions.exportToFile(selection, decisions);
      if (isRecord(written) && written.cancelled === true) return;
      const writeFailure = readActionError(written, uiText("settings.share.exportFailed"));
      if (writeFailure) throw new Error(writeFailure);
      setCandidates(null);
      setMessage(uiText("settings.share.exported"));
    });

  const beginImport = (): Promise<void> =>
    run(async () => {
      if (!actions) return;
      setCandidates(null);
      const raw = await actions.pickAndPreview();
      if (raw === null || (isRecord(raw) && raw.cancelled === true)) return;
      const failure = readActionError(raw, uiText("settings.share.previewFailed"));
      if (failure) throw new Error(failure);
      const parsed = readSetupPreview(raw);
      const grantId =
        isRecord(raw) && typeof raw.importGrantId === "string" ? raw.importGrantId : "";
      if (!parsed || !grantId) throw new Error(uiText("settings.share.notSetupFile"));
      setPreview({ preview: parsed, grantId });
      setSkip([]);
      setReplace([]);
    });

  const importNow = (): Promise<void> =>
    run(async () => {
      if (!actions || !preview) return;
      const result = await actions.importBundle(
        preview.grantId,
        preview.preview.digest,
        skip,
        replace
      );
      const summary = setupImportSummary(result);
      setPreview(null);
      if (summary.ok) setMessage(summary.message);
      else setError(summary.message);
    });

  const pendingCount = undecidedFindings(findings, decisions).length;

  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.share.title")}>
      <SettingsRow
        mode={mode}
        title={uiText("settings.share.row")}
        detail={uiText("settings.share.rowDetail")}
      >
        <SettingsButton mode={mode} disabled={busy || !actions} onClick={() => void beginExport()}>
          {uiText("settings.share.export")}
        </SettingsButton>
        <SettingsButton mode={mode} disabled={busy || !actions} onClick={() => void beginImport()}>
          {uiText("settings.share.import")}
        </SettingsButton>
      </SettingsRow>
      {busy ? <SettingsNote mode={mode}>{uiText("settings.share.working")}</SettingsNote> : null}
      {message ? <SettingsNote mode={mode}>{message}</SettingsNote> : null}
      {error ? (
        <SettingsNote mode={mode}>
          <InlineError mode={mode}>{error}</InlineError>
        </SettingsNote>
      ) : null}

      {candidates && selection ? (
        <div
          role="group"
          aria-label={uiText("settings.share.exportGroup")}
          style={{ display: "flex", flexDirection: "column", gap: 4 }}
        >
          {candidates.skills.map((skill) => (
            <SettingsToggleRow
              key={`skill:${skill.id}`}
              mode={mode}
              label={uiText("settings.share.skill", { name: skill.name })}
              help={skill.description}
              checked={selection.skills.includes(skill.id)}
              onChange={(on) =>
                setSelection({ ...selection, skills: toggle(selection.skills, skill.id, on) })
              }
            />
          ))}
          {candidates.commands.map((name) => (
            <SettingsToggleRow
              key={`command:${name}`}
              mode={mode}
              label={uiText("settings.share.command", { name })}
              checked={selection.commands.includes(name)}
              onChange={(on) =>
                setSelection({ ...selection, commands: toggle(selection.commands, name, on) })
              }
            />
          ))}
          {candidates.agents.map((name) => (
            <SettingsToggleRow
              key={`agent:${name}`}
              mode={mode}
              label={uiText("settings.share.agent", { name })}
              checked={selection.agents.includes(name)}
              onChange={(on) =>
                setSelection({ ...selection, agents: toggle(selection.agents, name, on) })
              }
            />
          ))}
          {candidates.mcpServers.map((server) => (
            <SettingsToggleRow
              key={`mcp:${server.name}`}
              mode={mode}
              label={uiText("settings.share.mcpServer", { name: server.name })}
              help={server.detail}
              checked={selection.mcpServers.includes(server.name)}
              onChange={(on) =>
                setSelection({
                  ...selection,
                  mcpServers: toggle(selection.mcpServers, server.name, on)
                })
              }
            />
          ))}
          {candidates.hookCommandCount > 0 ? (
            <SettingsToggleRow
              mode={mode}
              label={uiText("settings.share.hooks", { count: candidates.hookCommandCount })}
              help={uiText("settings.share.hooksHelp")}
              checked={selection.hooks}
              onChange={(on) => setSelection({ ...selection, hooks: on })}
            />
          ) : null}
          {findings.map((finding) =>
            finding.blocked ? (
              <SettingsNote key={finding.id} mode={mode}>
                {uiText("settings.share.leftOut", { message: finding.message })}
              </SettingsNote>
            ) : (
              <div key={finding.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ flex: 1, ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
                  {finding.message}
                </span>
                <SegmentedControl
                  mode={mode}
                  label={uiText("settings.share.decisionFor", { location: finding.location })}
                  segments={[
                    {
                      value: "exclude",
                      label: uiText("settings.share.leaveOut"),
                      title: uiText("settings.share.leaveOutTitle")
                    },
                    {
                      value: "include",
                      label: uiText("settings.share.include"),
                      title: uiText("settings.share.includeTitle")
                    }
                  ]}
                  value={decisions[finding.id] ?? ("" as Decision)}
                  onChange={(value) => setDecisions({ ...decisions, [finding.id]: value })}
                />
              </div>
            )
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <SettingsButton
              mode={mode}
              variant="primary"
              disabled={busy || pendingCount > 0}
              onClick={() => void exportNow()}
            >
              {pendingCount > 0
                ? uiText("settings.share.decide", { count: pendingCount })
                : uiText("settings.share.exportButton")}
            </SettingsButton>
            <SettingsButton mode={mode} disabled={busy} onClick={() => setCandidates(null)}>
              {uiText("settings.common.cancel")}
            </SettingsButton>
          </div>
        </div>
      ) : null}

      {preview ? (
        <div
          role="group"
          aria-label={uiText("settings.share.importGroup")}
          style={{ display: "flex", flexDirection: "column", gap: 4 }}
        >
          {preview.preview.items.map((item) => (
            <div key={item.id} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <SettingsToggleRow
                mode={mode}
                label={uiText("settings.share.item", {
                  kind: item.kind,
                  name: item.name,
                  status:
                    item.status === "unchanged"
                      ? uiText("settings.share.status.unchanged")
                      : item.status === "conflict"
                        ? uiText("settings.share.status.conflict")
                        : uiText("settings.share.status.new")
                })}
                help={item.detail}
                disabled={item.status === "unchanged"}
                checked={!skip.includes(item.id)}
                onChange={(on) => setSkip(toggle(skip, item.id, !on))}
              />
              {item.status === "conflict" ? (
                <SettingsToggleRow
                  mode={mode}
                  label={uiText("settings.share.replaceMine")}
                  checked={replace.includes(item.id)}
                  onChange={(on) => setReplace(toggle(replace, item.id, on))}
                />
              ) : null}
              {item.warnings.map((warning) => (
                <SettingsNote key={warning} mode={mode}>
                  {warning}
                </SettingsNote>
              ))}
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <SettingsButton
              mode={mode}
              variant="primary"
              disabled={busy}
              onClick={() => void importNow()}
            >
              {uiText("settings.share.importButton")}
            </SettingsButton>
            <SettingsButton mode={mode} disabled={busy} onClick={() => setPreview(null)}>
              {uiText("settings.common.cancel")}
            </SettingsButton>
          </div>
        </div>
      ) : null}
    </SettingsPaneCard>
  );
}
