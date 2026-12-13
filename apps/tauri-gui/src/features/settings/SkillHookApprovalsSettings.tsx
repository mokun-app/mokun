/**
 * Approved skill hooks — the skill packages whose hooks the user allowed in
 * this workspace (the consent question's "Allow these hooks" answer). Lists
 * through `listSkillHookTrust` and withdraws one approval through
 * `revokeSkillHookTrust { skillId }`; the runtime owns the store, the
 * snapshots and what a revoke stops. Revoke asks first in a modal alert.
 */

import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { useCallback, useEffect, useState, type JSX } from "react";
import { shortSkillHookHash, type SkillHookApprovalView } from "../../domain/settings-extras.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  withAlpha,
  type ThemeMode,
  sizeStyle,
  inkStyle
} from "../../ui/theme/tokens.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { SettingsButton, SettingsNote, SettingsRow } from "./settings-controls.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface SkillHookApprovalsActions {
  load: () => Promise<SkillHookApprovalView[]>;
  /** Resolves `true` when an approval was removed. */
  revoke: (skillId: string) => Promise<boolean>;
}

export interface SkillHookApprovalsSettingsProps {
  mode: ThemeMode;
  actions: SkillHookApprovalsActions;
}

function errorText(err: unknown): string {
  return unknownErrorMessage(err);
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

export function SkillHookApprovalsSettings({
  mode,
  actions
}: SkillHookApprovalsSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const confirm = useConfirmAlert(mode);
  const [approvals, setApprovals] = useState<SkillHookApprovalView[]>([]);
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = actions.load;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void load()
      .then((value) => {
        if (cancelled) return;
        setApprovals(value);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorText(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const reload = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      setApprovals(await load());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [load]);

  const revoke = async (skillId: string): Promise<void> => {
    setRevoking(skillId);
    setError(null);
    setMessage(null);
    try {
      const revoked = await actions.revoke(skillId);
      setMessage(
        revoked
          ? uiText("settings.skillHooks.revoked", { skill: skillId })
          : uiText("settings.skillHooks.notApproved", { skill: skillId })
      );
    } catch (err) {
      setError(errorText(err));
      return;
    } finally {
      setRevoking(null);
    }
    await reload();
  };

  const busy = loading || revoking !== null;

  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("settings.skillHooks.title")}
      subtitle={uiText("settings.skillHooks.subtitle")}
    >
      <SettingsRow
        mode={mode}
        title={uiText("settings.skillHooks.count", { count: approvals.length })}
      >
        {loading ? <Spinner size="mini" /> : null}
        <SettingsButton mode={mode} disabled={busy} onClick={() => void reload()}>
          <PhosphorGlyph id="arrow-clockwise" size={iconSizes.inline} />
          {uiAction("page.reload").label}
        </SettingsButton>
      </SettingsRow>
      <SettingsNote mode={mode}>{uiText("settings.skillHooks.note")}</SettingsNote>

      {loading && approvals.length === 0 ? (
        <EmptyState compact mode={mode} text={uiText("settings.common.loading")} />
      ) : approvals.length === 0 && error === null ? (
        <EmptyState compact mode={mode} text={uiText("settings.skillHooks.empty")} />
      ) : approvals.length > 0 ? (
        <ul
          aria-label={uiText("settings.skillHooks.listLabel")}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 0
          }}
        >
          {approvals.map((approval, index) => {
            const hash = shortSkillHookHash(approval.trustHash);
            return (
              <li
                key={approval.skillId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: index === 0 ? "0 0 8px" : "8px 0",
                  borderTop:
                    index === 0 ? undefined : `1px solid ${withAlpha(palette.borderSoft, 0.75)}`
                }}
              >
                <div
                  style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}
                >
                  <span
                    style={{ ...inkStyle(palette.ink, "body", "medium"), overflowWrap: "anywhere" }}
                  >
                    {approval.skillId}
                  </span>
                  <span
                    title={approval.sourceDir ?? undefined}
                    style={{
                      fontFamily: fontStacks.mono,
                      ...sizeStyle("caption"),
                      color: palette.inkMuted,
                      overflowWrap: "anywhere"
                    }}
                  >
                    {approval.sourceDir ?? uiText("settings.skillHooks.noPath")}
                  </span>
                  {hash ? (
                    <span
                      title={approval.trustHash}
                      style={{
                        fontFamily: fontStacks.mono,
                        ...sizeStyle("caption"),
                        color: palette.inkMuted
                      }}
                    >
                      sha256 {hash}
                    </span>
                  ) : null}
                </div>
                <SettingsButton
                  mode={mode}
                  disabled={busy}
                  aria-label={uiText("settings.skillHooks.revokeLabel", {
                    skill: approval.skillId
                  })}
                  onClick={() =>
                    confirm.ask(
                      revokeRequest(approval.skillId, () => void revoke(approval.skillId))
                    )
                  }
                >
                  {revoking === approval.skillId
                    ? uiText("settings.skillHooks.revoking")
                    : uiText("settings.skillHooks.revoke")}
                </SettingsButton>
              </li>
            );
          })}
        </ul>
      ) : null}

      {message !== null ? (
        <SettingsNote mode={mode}>
          <span role="status">{message}</span>
        </SettingsNote>
      ) : null}
      {error !== null ? (
        <SettingsNote mode={mode}>
          <InlineError mode={mode}>{error}</InlineError>
        </SettingsNote>
      ) : null}
      {confirm.element}
    </SettingsPaneCard>
  );
}
