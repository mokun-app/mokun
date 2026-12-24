/**
 * Settings › Shell & Security › Permission Rules — the layered allow / ask /
 * deny rules (`getPermissionRules`; Swift `PermissionRulesSection`). Lists the
 * layer files, the rules by decision with their source, ignored allow rules,
 * the default mode and load errors. Rules of the layers the runtime reports
 * as editable (user file, project-local file) are added and removed here
 * (`addPermissionRule` / `removePermissionRule`), and a `kept` rule gone from the
 * project's file can be removed too; every other row is locked.
 */

import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { useCallback, useEffect, useState, type JSX } from "react";
import { approvalModeChrome } from "../../domain/approval-mode.js";
import {
  PERMISSION_RULE_DECISIONS,
  isPermissionRuleRemovable,
  permissionRuleDecisionLabel,
  permissionRuleSourceLabel,
  permissionRuleSourceMayGrant,
  type PermissionRuleDecision,
  type PermissionRuleEditOp,
  type PermissionRuleSource,
  type PermissionRuleView,
  type PermissionRulesView
} from "../../domain/permission-rules.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { PermissionRuleAddRow } from "./PermissionRuleAddRow.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsDivider, SettingsNote, SettingsRow } from "./settings-controls.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

const DECISION_RULES_LABEL: Record<PermissionRuleDecision, string> = {
  deny: uiText("settings.permissions.decisionRules.deny"),
  ask: uiText("settings.permissions.decisionRules.ask"),
  allow: uiText("settings.permissions.decisionRules.allow")
};

export interface PermissionRulesActions {
  load: () => Promise<PermissionRulesView>;
  /** Absent → the card is read-only. Resolves to the refreshed view; rejects with the runtime's refusal. */
  edit?: (
    op: PermissionRuleEditOp,
    layer: PermissionRuleSource,
    decision: PermissionRuleDecision,
    rule: string
  ) => Promise<PermissionRulesView>;
}

export interface PermissionRulesSettingsProps {
  mode: ThemeMode;
  actions: PermissionRulesActions;
}

const DECISION_GLYPH: Record<PermissionRuleDecision, string> = {
  deny: "minus-circle",
  ask: "hand-palm",
  allow: "check-circle"
};

const DECISION_TONE = { deny: "danger", ask: "warning", allow: "success" } as const;

function errorText(err: unknown): string {
  return unknownErrorMessage(err);
}

function SourceBadge({
  mode,
  source
}: {
  mode: ThemeMode;
  source: PermissionRuleSource;
}): JSX.Element {
  return (
    <Badge mode={mode} tone={permissionRuleSourceMayGrant(source) ? "accent" : "muted"}>
      {permissionRuleSourceLabel(source)}
    </Badge>
  );
}

const LIST_STYLE = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column"
} as const;

/** The remove control, or the lock of a rule that stays. */
function RuleControl({
  mode,
  rule,
  removable,
  saving,
  onRemove
}: {
  mode: ThemeMode;
  rule: PermissionRuleView;
  removable: boolean;
  saving: boolean;
  /** Absent → the card is read-only. */
  onRemove: (() => void) | undefined;
}): JSX.Element | null {
  if (!onRemove) return null;
  if (removable) {
    return (
      <ToolbarButton
        mode={mode}
        label={uiText("settings.permissions.removeRule", { rule: rule.raw })}
        glyph="minus-circle"
        disabled={saving}
        onClick={onRemove}
      />
    );
  }
  return (
    <span
      aria-label={uiText("settings.permissions.readOnlyRule")}
      title={uiText("settings.permissions.readOnlyHint")}
      style={{
        display: "inline-flex",
        width: 26,
        justifyContent: "center",
        color: paletteFor(mode).inkMuted
      }}
    >
      <PhosphorGlyph id="lock" size={iconSizes.inline} />
    </span>
  );
}

function RuleRow(props: {
  mode: ThemeMode;
  rule: PermissionRuleView;
  removable: boolean;
  saving: boolean;
  onRemove: (() => void) | undefined;
}): JSX.Element {
  const { mode, rule } = props;
  const palette = paletteFor(mode);
  return (
    <div style={RULE_ROW_STYLE}>
      <span
        aria-hidden="true"
        style={{ display: "inline-flex", color: palette[DECISION_TONE[rule.decision]] }}
      >
        <PhosphorGlyph id={DECISION_GLYPH[rule.decision]} size={iconSizes.control} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <span title={rule.raw} style={{ ...monoStyle(), color: palette.ink }}>
          {rule.raw}
        </span>
        {rule.kept ? (
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
            {uiText("settings.permissions.keptRule")}
          </span>
        ) : null}
      </span>
      <SourceBadge mode={mode} source={rule.source} />
      <RuleControl {...props} />
    </div>
  );
}

const RULE_ROW_STYLE = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "6px 0"
} as const;

function monoStyle() {
  return {
    fontFamily: fontStacks.mono,
    ...sizeStyle("monoCaption"),
    overflowWrap: "anywhere",
    minWidth: 0
  } as const;
}

export function PermissionRulesSettings({
  mode,
  actions
}: PermissionRulesSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const [view, setView] = useState<PermissionRulesView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const load = actions.load;
  const edit = actions.edit;

  const runEdit = useCallback(
    async (
      op: PermissionRuleEditOp,
      layer: PermissionRuleSource,
      decision: PermissionRuleDecision,
      rule: string
    ): Promise<boolean> => {
      if (!edit) return false;
      setSaving(true);
      try {
        setView(await edit(op, layer, decision, rule));
        setEditError(null);
        return true;
      } catch (err) {
        setEditError(errorText(err));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [edit]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void load()
      .then((value) => {
        if (cancelled) return;
        setView(value);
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
      setView(await load());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [load]);

  const mono = monoStyle();
  const row = RULE_ROW_STYLE;
  const ruleCount = view?.rules.length ?? 0;
  const summary =
    view === null
      ? loading
        ? uiText("settings.common.loading")
        : uiText("settings.permissions.notLoaded")
      : ruleCount === 0
        ? uiText("settings.permissions.noRules")
        : uiText("settings.permissions.ruleCount", { count: ruleCount });

  const errorLine = (text: string, key?: string): JSX.Element => (
    <InlineError key={key} mode={mode} size="body">
      {text}
    </InlineError>
  );

  return (
    <>
      <SettingsPaneCard
        mode={mode}
        title={uiText("settings.permissions.title")}
        subtitle={uiText("settings.permissions.subtitle")}
      >
        <SettingsRow mode={mode} title={summary}>
          {loading ? <Spinner size="mini" /> : null}
          <SettingsButton mode={mode} disabled={loading} onClick={() => void reload()}>
            <PhosphorGlyph id="arrow-clockwise" size={iconSizes.inline} />
            {uiAction("page.reload").label}
          </SettingsButton>
        </SettingsRow>
        <SettingsNote mode={mode}>{uiText("settings.permissions.note")}</SettingsNote>
        {error !== null ? errorLine(error) : null}
        {view !== null ? view.errors.map((message) => errorLine(message, message)) : null}
        {view?.defaultMode ? (
          <SettingsRow mode={mode} title={uiText("settings.permissions.defaultMode")}>
            <span
              aria-label={uiText("settings.permissions.defaultMode")}
              title={approvalModeChrome(view.defaultMode).help}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                ...sizeStyle("body", "semibold"),
                color: palette.inkSecondary
              }}
            >
              <PhosphorGlyph
                id={approvalModeChrome(view.defaultMode).glyph}
                size={iconSizes.inline}
              />
              {approvalModeChrome(view.defaultMode).label}
            </span>
          </SettingsRow>
        ) : null}
      </SettingsPaneCard>

      {view !== null ? (
        <>
          {view.files.length > 0 ? (
            <SettingsPaneCard mode={mode} title={uiText("settings.permissions.files")}>
              <ul aria-label={uiText("settings.permissions.filesLabel")} style={LIST_STYLE}>
                {view.files.map((file, index) => (
                  <li key={file.path}>
                    {index > 0 ? <SettingsDivider mode={mode} /> : null}
                    <div style={row}>
                      <span
                        title={file.path}
                        style={{
                          ...mono,
                          flex: 1,
                          color: file.exists ? palette.ink : palette.inkMuted
                        }}
                      >
                        {file.path}
                      </span>
                      <SourceBadge mode={mode} source={file.source} />
                      <span
                        style={{
                          minWidth: 72,
                          textAlign: "end",
                          ...sizeStyle("bodySmall"),
                          color: file.exists ? palette.success : palette.inkMuted
                        }}
                      >
                        {file.exists
                          ? uiText("settings.permissions.present")
                          : uiText("settings.permissions.notPresent")}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </SettingsPaneCard>
          ) : null}

          {view.rules.length === 0 ? (
            <SettingsPaneCard mode={mode} title={uiText("settings.permissions.rules")}>
              <EmptyState compact mode={mode} text={uiText("settings.permissions.empty")} />
            </SettingsPaneCard>
          ) : (
            PERMISSION_RULE_DECISIONS.map((decision) => {
              const rules = view.rules.filter((rule) => rule.decision === decision);
              if (rules.length === 0) return null;
              const label = permissionRuleDecisionLabel(decision);
              return (
                <SettingsPaneCard key={decision} mode={mode} title={`${label} (${rules.length})`}>
                  <ul aria-label={DECISION_RULES_LABEL[decision]} style={LIST_STYLE}>
                    {rules.map((rule, index) => (
                      <li key={`${rule.source}|${rule.raw}`}>
                        {index > 0 ? <SettingsDivider mode={mode} /> : null}
                        <RuleRow
                          mode={mode}
                          rule={rule}
                          removable={isPermissionRuleRemovable(view, rule)}
                          saving={saving}
                          onRemove={
                            edit
                              ? () => void runEdit("remove", rule.source, rule.decision, rule.raw)
                              : undefined
                          }
                        />
                      </li>
                    ))}
                  </ul>
                </SettingsPaneCard>
              );
            })
          )}

          {edit && view.editableLayers.length > 0 ? (
            <SettingsPaneCard mode={mode} title={uiText("settings.permissions.addRule")}>
              <PermissionRuleAddRow
                mode={mode}
                view={view}
                saving={saving}
                onAdd={(layer, decision, rule) => runEdit("add", layer, decision, rule)}
              />
              {editError !== null ? (
                <SettingsNote mode={mode}>{errorLine(editError)}</SettingsNote>
              ) : null}
            </SettingsPaneCard>
          ) : editError !== null ? (
            errorLine(editError)
          ) : null}

          {view.ignoredAllowRules.length > 0 ? (
            <SettingsPaneCard
              mode={mode}
              title={uiText("settings.permissions.ignoredTitle", {
                count: view.ignoredAllowRules.length
              })}
              subtitle={uiText("settings.permissions.ignoredSubtitle")}
            >
              <ul
                aria-label={uiText("settings.permissions.ignoredLabel")}
                style={{ ...LIST_STYLE, gap: 4 }}
              >
                {view.ignoredAllowRules.map((raw) => (
                  <li
                    key={raw}
                    title={raw}
                    style={{ ...mono, color: palette.inkMuted, textDecoration: "line-through" }}
                  >
                    {raw}
                  </li>
                ))}
              </ul>
            </SettingsPaneCard>
          ) : null}
        </>
      ) : null}
    </>
  );
}
