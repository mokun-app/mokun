/**
 * Two parts of the editor session that stand on their own: the handle (the form's own missing
 * parts, the runtime's verdict on the handle, the suggestion that follows the title) and
 * "Reload" (the file as it is on disk replaces the form).
 */

import { useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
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
  ownHandle: string | undefined;
  home: string | null | undefined;
  setDraft: Dispatch<SetStateAction<AgentDraft>>;
  baseline: string;
  setBaseline: (baseline: string) => void;
  latestDraft: MutableRefObject<AgentDraft>;
  suggest: AgentEditorServices["suggestName"];
}): {
  check: AgentDraftCheck;
  edit: (next: Partial<AgentDraft>) => void;
  suggested: { askAgain: () => void };
} {
  const { draft, setDraft, baseline, latestDraft } = input;
  const edit = (next: Partial<AgentDraft>): void => setDraft((prev) => ({ ...prev, ...next }));
  // The runtime's handle for the title is part of the form as opened, not an edit of the person's.
  const adoptHandle = (handle: string): void => {
    const clean = draftSnapshot(latestDraft.current) === baseline;
    edit({ handle });
    if (clean) input.setBaseline(draftSnapshot({ ...latestDraft.current, handle }));
  };
  const lookup = useSuggestedHandle({
    draft,
    ownHandle: input.ownHandle,
    home: input.home,
    adopt: adoptHandle,
    suggest: input.suggest
  });
  const own = checkAgentDraft(draft);
  const held = lookup.reason !== null || lookup.checking;
  const check: AgentDraftCheck = held
    ? { handle: lookup.reason, checking: lookup.checking, blocking: "handle" }
    : own;
  return { check, edit, suggested: lookup };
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
