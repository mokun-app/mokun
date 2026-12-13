/**
 * The "In a chat project" dialog's state: which chat project is chosen and the
 * one runtime call (`handOffDesignToChatProject`). The runtime owns the copy,
 * so a refusal only needs showing. "Have it built as an app" has its own
 * picker (`use-design-handoff.tsx`).
 */

import { useCallback, useState, type JSX } from "react";
import {
  handOffChatTargets,
  handOffPreselection,
  type HandOffOutcome
} from "../application/design-hand-off.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { DesignHandOffDialog, type HandOffPhase } from "../features/design/DesignHandOffDialog.js";
import { uiText } from "../i18n/ui-text.js";
import type { ThemeMode } from "../ui/theme/tokens.js";

/** The chat half of the continuation: the chat projects, the runtime call, and the Chat tab. */
export interface DesignHandoffChat {
  /** Every chat project the runtime lists (designs included; they are never targets). */
  projects: ReadonlyArray<ChatProjectSummary>;
  /** Folder of the project the Chat tab shows. */
  activeProjectRoot: string | null;
  handOff: (designId: string, targetProjectId: string) => Promise<HandOffOutcome>;
  /** The Chat tab, on that project, with `openRef` (the copy's first page) open in the Canvas. */
  open: (project: ChatProjectSummary, openRef?: string) => void;
}

interface ChoiceState {
  designId: string;
  selectedId: string | null;
  phase: HandOffPhase;
}

export function useDesignHandOffChoice(input: {
  theme: ThemeMode;
  chat: DesignHandoffChat | undefined;
}): { open: ((designId: string) => void) | null; dialog: JSX.Element | null } {
  const { theme, chat } = input;
  const [state, setState] = useState<ChoiceState | null>(null);

  const open = useCallback(
    (designId: string): void => {
      if (!chat) return;
      const design = chat.projects.find((project) => project.id === designId);
      if (!design) return;
      const targets = handOffChatTargets(chat.projects, design);
      setState({
        designId,
        selectedId: handOffPreselection(targets, chat.activeProjectRoot),
        phase: { kind: "choosing" }
      });
    },
    [chat]
  );

  const opener = chat ? open : null;
  if (!state || !chat) return { open: opener, dialog: null };
  const design = chat.projects.find((project) => project.id === state.designId);
  if (!design) return { open: opener, dialog: null };
  const targets = handOffChatTargets(chat.projects, design);
  const selected = targets.find((target) => target.project.id === state.selectedId)?.project;

  const confirm = (): void => {
    if (!selected || state.phase.kind === "running") return;
    setState({ ...state, phase: { kind: "running" } });
    void chat
      .handOff(state.designId, selected.id)
      .catch(
        (cause: unknown): HandOffOutcome => ({
          success: false,
          error: unknownErrorMessage(cause)
        })
      )
      .then((outcome) =>
        setState((prev) =>
          prev && prev.designId === state.designId
            ? {
                ...prev,
                phase: outcome.success
                  ? {
                      kind: "done",
                      projectName: selected.name,
                      path: outcome.path,
                      ...(outcome.openRef ? { openRef: outcome.openRef } : {})
                    }
                  : {
                      kind: "failed",
                      message: outcome.error || uiText("designFolders.handoff.failed")
                    }
              }
            : prev
        )
      );
  };

  const dialog = (
    <DesignHandOffDialog
      mode={theme}
      designName={design.name}
      targets={targets}
      selectedId={state.selectedId}
      onSelect={(projectId) =>
        setState((prev) =>
          prev && prev.phase.kind !== "running"
            ? { ...prev, selectedId: projectId, phase: { kind: "choosing" } }
            : prev
        )
      }
      phase={state.phase}
      onConfirm={confirm}
      onOpenProject={() => {
        setState(null);
        if (selected) {
          chat.open(selected, state.phase.kind === "done" ? state.phase.openRef : undefined);
        }
      }}
      onClose={() => setState(null)}
    />
  );
  return { open: opener, dialog };
}
