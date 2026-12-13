/**
 * "Ablauf zu Beginn": the saved browser Ablauf an agent-mode run replays before
 * its instructions. A menu over the names `browserPaneWorkflows` lists; a name
 * the list no longer holds stays selectable (as the file has it) until changed.
 */

import { useEffect, useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

const NONE = "";

export function AgentFlowField({
  mode,
  value,
  disabled,
  listFlows,
  onChange
}: {
  mode: ThemeMode;
  value: string | null;
  disabled: boolean;
  listFlows: () => Promise<string[] | null>;
  onChange: (flow: string | null) => void;
}): JSX.Element {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    void listFlows().then((listed) => {
      if (current) setNames(listed ?? []);
    });
    return () => {
      current = false;
    };
  }, [listFlows]);
  const offered = value && !names.includes(value) ? [value, ...names] : names;
  const options: PopupMenuOption<string>[] = [
    { value: NONE, label: uiText("agents.editor.workflowNone") },
    ...offered.map((name) => ({ value: name, label: name }))
  ];
  return (
    <SettingsRow
      mode={mode}
      title={uiText("agents.editor.workflowLabel")}
      detail={uiText("agents.editor.workflowNote")}
    >
      <PopupMenuButton
        mode={mode}
        variant="bezel"
        ariaLabel={uiText("agents.editor.workflowLabel")}
        options={options}
        value={value ?? NONE}
        disabled={disabled}
        onSelect={(next) => onChange(next === NONE ? null : next)}
        align="end"
      />
    </SettingsRow>
  );
}
