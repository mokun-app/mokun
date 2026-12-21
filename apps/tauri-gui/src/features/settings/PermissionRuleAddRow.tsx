/**
 * Settings › Permission Rules — the add-rule rows (Swift
 * `PermissionRulesCard.addRuleRows`): rule kind and target layer as segmented
 * controls, the rule text, Add. Only layers the runtime reports as editable
 * are offered; an allow rule into a layer whose allows are ignored is blocked
 * here with the reason (the runtime refuses it too).
 */

import { useState, type JSX } from "react";
import {
  PERMISSION_RULE_DECISIONS,
  permissionRuleDecisionLabel,
  permissionRuleDraftBlockedReason,
  permissionRuleLayerEditLabel,
  type PermissionRuleDecision,
  type PermissionRuleSource,
  type PermissionRulesView
} from "../../domain/permission-rules.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsRow } from "./settings-controls.js";
import { uiText } from "../../i18n/ui-text.js";
import { TextField } from "../../ui/primitives/TextField.js";

const DECISION_RULE_LABEL: Record<PermissionRuleDecision, string> = {
  deny: uiText("settings.permissions.decisionRule.deny"),
  ask: uiText("settings.permissions.decisionRule.ask"),
  allow: uiText("settings.permissions.decisionRule.allow")
};

export interface PermissionRuleAddRowProps {
  mode: ThemeMode;
  view: PermissionRulesView;
  saving: boolean;
  /** Resolves true when the rule was written (the draft is then cleared). */
  onAdd: (
    layer: PermissionRuleSource,
    decision: PermissionRuleDecision,
    rule: string
  ) => Promise<boolean>;
}

export function PermissionRuleAddRow({
  mode,
  view,
  saving,
  onAdd
}: PermissionRuleAddRowProps): JSX.Element | null {
  const palette = paletteFor(mode);
  const [draft, setDraft] = useState("");
  const [decision, setDecision] = useState<PermissionRuleDecision>("deny");
  const [chosenLayer, setLayer] = useState<PermissionRuleSource>("user");
  const first = view.editableLayers[0];
  if (!first) return null;
  // Keep the draft on a layer the runtime still reports.
  const layer = view.editableLayers.some((entry) => entry.source === chosenLayer)
    ? chosenLayer
    : first.source;
  const blocked = permissionRuleDraftBlockedReason(view, decision, layer);
  const rule = draft.trim();
  const canAdd = !saving && rule.length > 0 && blocked === undefined;
  const submit = async (): Promise<void> => {
    if (!canAdd) return;
    if (await onAdd(layer, decision, rule)) setDraft("");
  };

  return (
    <div
      aria-label={uiText("settings.permissions.addLabel")}
      role="group"
      style={{ display: "flex", flexDirection: "column", gap: 12 }}
    >
      <SettingsRow mode={mode} title={uiText("settings.permissions.kind")}>
        <SegmentedControl
          mode={mode}
          label={uiText("settings.permissions.kindLabel")}
          scale="settings"
          value={decision}
          onChange={setDecision}
          segments={PERMISSION_RULE_DECISIONS.map((value) => ({
            value,
            label: DECISION_RULE_LABEL[value],
            title: permissionRuleDecisionLabel(value)
          }))}
        />
      </SettingsRow>
      <SettingsRow mode={mode} title={uiText("settings.permissions.settingsFile")}>
        <SegmentedControl
          mode={mode}
          label={uiText("settings.permissions.settingsFile")}
          scale="settings"
          value={layer}
          onChange={setLayer}
          segments={view.editableLayers.map((entry) => ({
            value: entry.source,
            label: uiText("settings.permissions.writeTo", { path: entry.path }),
            title: permissionRuleLayerEditLabel(entry.source)
          }))}
        />
      </SettingsRow>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <TextField
          size="settings"
          mode={mode}
          aria-label={uiText("settings.permissions.ruleLabel")}
          placeholder={uiText("settings.permissions.rulePlaceholder")}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
          style={{ flex: 1 }}
        />
        <SettingsButton mode={mode} disabled={!canAdd} onClick={() => void submit()}>
          <PhosphorGlyph id="plus" size={iconSizes.inline} />
          {uiText("settings.common.add")}
        </SettingsButton>
      </div>
      {blocked !== undefined ? (
        <p
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            margin: 0,
            ...sizeStyle("bodySmall"),
            color: palette.warning
          }}
        >
          <PhosphorGlyph id="warning" size={iconSizes.inline} />
          {blocked}
        </p>
      ) : null}
    </div>
  );
}
