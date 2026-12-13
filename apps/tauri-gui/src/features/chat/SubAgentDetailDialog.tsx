/**
 * Sub-agent details in the shell dialog — Swift `SubAgentDetailView`
 * (`SubAgentDetailView.swift`): the shell dialog chrome (`ShellModalHost`,
 * dimmed + blurred backdrop, ✕ / Escape / backdrop click) in its `detail`
 * size around the shared `SubAgentDetailContent`. It is the fallback for a
 * collapsed inspector; the owning row re-renders it, so a running agent keeps
 * streaming into the open dialog. Portaled to `<body>` so no transformed
 * timeline ancestor clips it.
 */

import type { JSX } from "react";
import type { SubAgentRowModel, SubAgentView } from "../../domain/sub-agents.js";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { ShellModalCloseButton, ShellModalHost } from "../shell/ShellModal.js";
import { fontStacks, type ThemeMode } from "../../ui/theme/tokens.js";
import { SubAgentDetailContent } from "./SubAgentDetailContent.js";
import { uiText } from "../../i18n/ui-text.js";

/** Room the header leaves for the close button. @provenance design */
const CLOSE_BUTTON_INSET = 46;

export function SubAgentDetailDialog({
  mode,
  name,
  model,
  roster,
  now,
  onClose
}: {
  mode: ThemeMode;
  name: string;
  model: SubAgentRowModel;
  roster: SubAgentView | undefined;
  now: number;
  onClose: () => void;
}): JSX.Element {
  return (
    <ShellModalHost
      mode={mode}
      label={uiText("chat.subAgent.details", { name })}
      variant="detail"
      onDismiss={onClose}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minHeight: 0,
          fontFamily: fontStacks.chrome
        }}
      >
        <ShellModalCloseButton mode={mode} onClose={onClose} />
        <SubAgentDetailContent
          mode={mode}
          name={name}
          model={model}
          roster={roster}
          now={now}
          inset={SHELL_MODAL_METRICS.contentInset}
          headerEndInset={CLOSE_BUTTON_INSET}
          stepsOpen
        />
      </div>
    </ShellModalHost>
  );
}
