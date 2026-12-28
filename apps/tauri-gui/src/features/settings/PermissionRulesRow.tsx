/**
 * "Permission rules" of one level (Swift `PermissionRulesRow`): collapsed to their number, opened to one
 * line per rule and a field to add one. The runtime validates, writes and refuses.
 */

import { useCallback, useEffect, useState, type JSX, type ReactNode } from "react";
import { approvalModeChrome } from "../../domain/approval-mode.js";
import {
  draftDecisions,
  editedPermissionLayer,
  isPermissionRuleRemovable,
  permissionRuleDecisionLabel,
  permissionRuleSourceLabel,
  permissionRulesAt,
  type PermissionRuleDecision,
  type PermissionRuleView,
  type PermissionRulesView
} from "../../domain/permission-rules.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  fontStacks,
  iconSizes,
  paletteFor,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SettingsDisclosureRow } from "./SettingsMarkedRow.js";
import { SettingsButton, SettingsNote, SettingsRow } from "./settings-controls.js";
import type { PermissionRulesActions } from "./shell-security-port.js";

type Edit = Parameters<PermissionRulesActions["edit"]>;

interface PermissionRulesState {
  view: PermissionRulesView | null;
  failures: string[];
  saving: boolean;
  /** Resolves true when the runtime wrote it. */
  edit: (...change: Edit) => Promise<boolean>;
}

function usePermissionRules(actions: PermissionRulesActions): PermissionRulesState {
  const [view, setView] = useState<PermissionRulesView | null>(null);
  const [loadFailure, setLoadFailure] = useState<string | null>(null);
  const [editFailure, setEditFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void actions
      .load()
      .then((next) => {
        if (!live) return;
        setView(next);
        setLoadFailure(null);
      })
      .catch((error: unknown) => {
        if (!live) return;
        setLoadFailure(
          uiText("shellSecurity.rules.loadFailed", { error: unknownErrorMessage(error) })
        );
      });
    return () => {
      live = false;
    };
  }, [actions]);
  const edit = useCallback(
    async (...change: Edit): Promise<boolean> => {
      setSaving(true);
      try {
        setView(await actions.edit(...change));
        setEditFailure(null);
        return true;
      } catch (error) {
        setEditFailure(unknownErrorMessage(error));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [actions]
  );
  const failures = [...(view?.errors ?? []), loadFailure, editFailure].filter(
    (failure): failure is string => failure !== null
  );
  return { view, failures, saving, edit };
}

function RuleLine({
  mode,
  decision,
  raw,
  note,
  hint,
  children
}: {
  mode: ThemeMode;
  decision: PermissionRuleDecision;
  raw: string;
  note: string | null;
  /** The file behind the note. */
  hint?: string | undefined;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div role="listitem" style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
      <span
        style={{ ...sizeStyle("bodySmall", "medium"), color: palette.inkSecondary, minWidth: 64 }}
      >
        {permissionRuleDecisionLabel(decision)}
      </span>
      <span
        data-selectable=""
        style={{
          flex: 1,
          minWidth: 0,
          fontFamily: fontStacks.mono,
          ...sizeStyle("monoCaption"),
          overflowWrap: "anywhere",
          color: palette.ink
        }}
      >
        {raw}
      </span>
      {note ? (
        <span title={hint} style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {note}
        </span>
      ) : null}
      {children}
    </div>
  );
}

function TrailingGlyph({
  mode,
  glyph,
  label
}: {
  mode: ThemeMode;
  glyph: "lock" | "warning";
  label?: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      {...(label
        ? { role: "img", "aria-label": label, title: uiText("shellSecurity.rules.editedInFile") }
        : { "aria-hidden": true })}
      style={{
        display: "inline-flex",
        width: controlSizes.toolbarButton,
        height: controlSizes.toolbarButton,
        alignItems: "center",
        justifyContent: "center",
        color: glyph === "warning" ? palette.warning : palette.inkMuted
      }}
    >
      <PhosphorGlyph id={glyph} size={iconSizes.caption} />
    </span>
  );
}

function AddRule({
  mode,
  decisions,
  saving,
  onAdd
}: {
  mode: ThemeMode;
  decisions: readonly PermissionRuleDecision[];
  saving: boolean;
  onAdd: (decision: PermissionRuleDecision, rule: string) => Promise<boolean>;
}): JSX.Element {
  const [draft, setDraft] = useState("");
  const [decision, setDecision] = useState<PermissionRuleDecision>("deny");
  const rule = draft.trim();
  const canAdd = !saving && rule !== "" && decisions.includes(decision);
  const submit = async (): Promise<void> => {
    if (canAdd && (await onAdd(decision, rule))) setDraft("");
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <PopupMenuButton
        mode={mode}
        variant="bezel"
        ariaLabel={uiText("shellSecurity.rules.kind")}
        value={decision}
        onSelect={setDecision}
        options={decisions.map((value) => ({ value, label: permissionRuleDecisionLabel(value) }))}
      />
      <TextField
        size="settings"
        mode={mode}
        mono
        aria-label={uiText("shellSecurity.rules.placeholder")}
        placeholder={uiText("shellSecurity.rules.placeholder")}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") void submit();
        }}
        style={{ flex: 1 }}
      />
      <SettingsButton mode={mode} disabled={!canAdd} onClick={() => void submit()}>
        {uiText("settings.common.add")}
      </SettingsButton>
    </div>
  );
}

function DefaultModeRow({
  mode,
  value
}: {
  mode: ThemeMode;
  value: NonNullable<PermissionRulesView["defaultMode"]>;
}): JSX.Element {
  const chrome = approvalModeChrome(value);
  return (
    <SettingsRow mode={mode} title={uiText("shellSecurity.rules.defaultMode")}>
      <span
        title={chrome.help}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          ...sizeStyle("body"),
          color: paletteFor(mode).inkSecondary
        }}
      >
        <PhosphorGlyph id={chrome.glyph} size={iconSizes.inline} />
        {chrome.label}
      </span>
    </SettingsRow>
  );
}

function RuleList({
  mode,
  layer,
  view,
  rules,
  ignored,
  saving,
  onRemove
}: {
  mode: ThemeMode;
  /** The layer edited here; a rule from another one says where it comes from. */
  layer: Edit[1];
  view: PermissionRulesView;
  rules: readonly PermissionRuleView[];
  ignored: readonly string[];
  saving: boolean;
  onRemove: (rule: PermissionRuleView) => void;
}): JSX.Element {
  const noteOf = (rule: PermissionRuleView): string | null => {
    if (rule.kept) return uiText("settings.permissions.keptRule");
    return rule.source === layer ? null : permissionRuleSourceLabel(rule.source);
  };
  return (
    <div role="list" aria-label={uiText("shellSecurity.rules.title")}>
      {rules.map((rule) => (
        <RuleLine
          key={`${rule.source}|${rule.decision}|${rule.raw}`}
          mode={mode}
          decision={rule.decision}
          raw={rule.raw}
          note={noteOf(rule)}
          hint={view.files.find((file) => file.source === rule.source)?.path}
        >
          {isPermissionRuleRemovable(view, rule) ? (
            <ToolbarButton
              mode={mode}
              glyph="x"
              label={uiText("settings.permissions.removeRule", { rule: rule.raw })}
              disabled={saving}
              onClick={() => onRemove(rule)}
            />
          ) : (
            <TrailingGlyph
              mode={mode}
              glyph="lock"
              label={uiText("shellSecurity.rules.readOnly")}
            />
          )}
        </RuleLine>
      ))}
      {ignored.map((raw) => (
        <RuleLine
          key={`ignored|${raw}`}
          mode={mode}
          decision="allow"
          raw={raw}
          note={uiText("shellSecurity.rules.ignored")}
        >
          <TrailingGlyph mode={mode} glyph="warning" />
        </RuleLine>
      ))}
    </div>
  );
}

export function PermissionRulesRow({
  mode,
  level,
  actions
}: {
  mode: ThemeMode;
  level: "app" | "code";
  actions: PermissionRulesActions;
}): JSX.Element {
  const { view, failures, saving, edit } = usePermissionRules(actions);
  const layer = editedPermissionLayer(level);
  const rules = view ? permissionRulesAt(view, level) : [];
  // Allow rules without effect; only a project's files can hold them.
  const ignored = level === "code" ? (view?.ignoredAllowRules ?? []) : [];
  const count = rules.length + ignored.length;
  const decisions = view ? draftDecisions(view, layer) : [];
  const title = uiText("shellSecurity.rules.title");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <SettingsDisclosureRow
        mode={mode}
        title={title}
        value={count > 0 ? count.toLocaleString(formatLocale) : null}
      >
        {level === "app" && view?.defaultMode ? (
          <DefaultModeRow mode={mode} value={view.defaultMode} />
        ) : null}
        {view && count > 0 ? (
          <RuleList
            mode={mode}
            layer={layer}
            view={view}
            rules={rules}
            ignored={ignored}
            saving={saving}
            onRemove={(rule) => void edit("remove", rule.source, rule.decision, rule.raw)}
          />
        ) : null}
        {decisions.length > 0 ? (
          <AddRule
            mode={mode}
            decisions={decisions}
            saving={saving}
            onAdd={(decision, rule) => edit("add", layer, decision, rule)}
          />
        ) : null}
        <SettingsNote mode={mode}>{uiText("shellSecurity.rules.order")}</SettingsNote>
      </SettingsDisclosureRow>
      {/* A broken file matters while the row is closed too. */}
      {failures.map((failure) => (
        <InlineError key={failure} mode={mode} size="body">
          {failure}
        </InlineError>
      ))}
    </div>
  );
}
