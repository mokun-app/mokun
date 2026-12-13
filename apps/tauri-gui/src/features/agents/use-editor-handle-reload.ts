/**
 * Two parts of the editor session that stand on their own: the handle (the runtime's refusal of a
 * taken one, the form edit, the suggestion that follows the title) and "Reload" (the file as it is
 * on disk replaces the form).
 */

import { useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  checkAgentDraft,
  draftFromAgent,
  type AgentDraft,
  type AgentDraftCheck,
  type AgentWriteScope
} from "../../domain/agent-editor.js";
import type { AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { draftSnapshot } from "./use-agents-workspace.js";
import { useSuggestedHandle } from "./use-suggested-handle.js";

export function useHandleState(input: {
  draft: AgentDraft;
  taken: readonly string[];
  handleTaken: boolean;
  setHandleTaken: (taken: boolean) => void;
  setDraft: Dispatch<SetStateAction<AgentDraft>>;
  baseline: string;
  setBaseline: (baseline: string) => void;
  latestDraft: MutableRefObject<AgentDraft>;
  suggest: (title: string) => Promise<string | null>;
}): {
  check: AgentDraftCheck;
  edit: (next: Partial<AgentDraft>) => void;
  suggested: { askAgain: () => void };
} {
  const { draft, handleTaken, setHandleTaken, setDraft, baseline, latestDraft } = input;
  const catalogCheck = checkAgentDraft(draft, input.taken);
  // The runtime refused the handle as taken (a file appeared meanwhile): it stays refused until edited.
  const check: AgentDraftCheck =
    handleTaken && catalogCheck.handle === null
      ? { handle: "taken", blocking: "handle" }
      : catalogCheck;
  const edit = (next: Partial<AgentDraft>): void => {
    if (next.handle !== undefined) setHandleTaken(false);
    setDraft((prev) => ({ ...prev, ...next }));
  };
  // The runtime's handle for the title is part of the form as opened, not an edit of the person's.
  const adoptHandle = (handle: string): void => {
    const clean = draftSnapshot(latestDraft.current) === baseline;
    setHandleTaken(false);
    setDraft((prev) => ({ ...prev, handle }));
    if (clean) input.setBaseline(draftSnapshot({ ...latestDraft.current, handle }));
  };
  return { check, edit, suggested: useSuggestedHandle(draft, adoptHandle, input.suggest) };
}

export function useReloadFromDisk(input: {
  original: AgentView | null;
  scope: AgentWriteScope;
  dirty: boolean;
  onReload: (agent: AgentView) => Promise<AgentView | null>;
  onError: (message: string | null) => void;
  /** Takes the file as the form: the draft and the digest the next save is conditional on. */
  adopt: (next: AgentDraft, digest: string | undefined) => void;
}) {
  const [confirmReload, setConfirmReload] = useState(false);
  const reload = async (): Promise<void> => {
    setConfirmReload(false);
    const fresh = input.original ? await input.onReload(input.original) : null;
    if (!fresh) {
      input.onError(uiText("agents.errors.load"));
      return;
    }
    input.adopt(draftFromAgent(fresh, input.scope), fresh.trustDigest);
  };
  const requestReload = (): void => (input.dirty ? setConfirmReload(true) : void reload());
  return { confirmReload, setConfirmReload, reload, requestReload };
}
