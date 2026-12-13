/**
 * The confirmation before a folder becomes searchable (project read-only
 * folder, chat working folder): what indexing it costs, from the runtime's
 * plan. Renders `presentFolderIndexPlan` only; without numbers (still
 * measuring, or the plan failed) the folder can be added all the same.
 */

import type { JSX } from "react";

import {
  presentFolderIndexPlan,
  type FolderIndexPlanState
} from "../../domain/folder-index-plan.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { paletteFor, type ThemeMode, weights, sizeStyle } from "../../ui/theme/tokens.js";

export function FolderIndexPlanDialog({
  mode,
  folderName,
  state,
  onAnswer
}: {
  mode: ThemeMode;
  folderName: string;
  state: FolderIndexPlanState;
  onAnswer: (confirmed: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const view = presentFolderIndexPlan(state, folderName);
  return (
    <Dialog
      mode={mode}
      title={view.title}
      glyph="folder"
      width={440}
      onClose={() => onAnswer(false)}
      footer={
        <>
          <Button mode={mode} variant="ghost" onClick={() => onAnswer(false)}>
            {uiText("chat.common.cancel")}
          </Button>
          <Button mode={mode} variant="primary" onClick={() => onAnswer(true)}>
            {view.confirmLabel}
          </Button>
        </>
      }
    >
      <div
        data-testid="folder-index-plan"
        style={{ display: "flex", flexDirection: "column", gap: 10, ...sizeStyle("bodySmall") }}
      >
        <p style={{ margin: 0, color: palette.inkSecondary }}>{view.intro}</p>
        <ul
          aria-live="polite"
          style={{
            margin: 0,
            padding: 0,
            listStyle: "none",
            display: "flex",
            flexDirection: "column",
            gap: 2,
            color: palette.ink,
            fontWeight: weights.medium
          }}
        >
          {view.facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
        {view.notes.length > 0 ? (
          <ul
            style={{
              margin: 0,
              padding: 0,
              listStyle: "none",
              display: "flex",
              flexDirection: "column",
              gap: 4,
              color: palette.warning,
              ...sizeStyle("caption")
            }}
          >
            {view.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </Dialog>
  );
}
