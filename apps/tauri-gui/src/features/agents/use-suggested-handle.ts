/**
 * The handle of a new agent, all of it the runtime's (`suggestAgentName`): it follows the title
 * until the person types one, and a typed (or pre-filled) one is checked, both asked a moment
 * after the text stopped changing. An answer that cannot be had leaves the handle as it was and
 * blocks nothing: the save re-validates.
 */

import { useEffect, useState } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { AgentDraft } from "../../domain/agent-editor.js";
import { useDebouncedAsync } from "./use-debounced-async.js";

export interface HandleLookup {
  /** The runtime's reason against the typed handle, when it refuses it. */
  reason: string | null;
  /** The typed handle has no answer yet. */
  checking: boolean;
  /** Ask again for the same title or handle (the runtime refused it on save). */
  askAgain: () => void;
}

export function useSuggestedHandle(input: {
  draft: Pick<AgentDraft, "isNew" | "handleEdited" | "title" | "handle">;
  /** The handle of the agent the form copies: the copy keeps it and shadows the original. */
  ownHandle: string | undefined;
  /** The project the agent will live in; absent = the one on screen. */
  home: string | null | undefined;
  adopt: (handle: string) => void;
  suggest: AgentEditorServices["suggestName"];
}): HandleLookup {
  const { draft, home, adopt, suggest } = input;
  const [round, setRound] = useState(0);
  const title = draft.title.trim();
  const follows = draft.isNew && !draft.handleEdited;
  const answer = useDebouncedAsync(
    follows && title !== "" ? `${round}\u0000${home}\u0000${title}` : null,
    () => suggest(title, undefined, home)
  );
  const typed =
    draft.isNew && draft.handleEdited && draft.handle !== "" && draft.handle !== input.ownHandle;
  const check = useDebouncedAsync(typed ? `${round}\u0000${home}\u0000${draft.handle}` : null, () =>
    suggest(title, draft.handle, home)
  );

  useEffect(() => {
    if (answer.value !== null && follows) adopt(answer.value.name);
  }, [answer.value]);

  // A cleared title clears the handle that followed it.
  useEffect(() => {
    if (follows && title === "" && draft.handle !== "") adopt("");
  }, [follows, title]);

  return {
    reason: check.value?.valid === false ? check.value.reason : null,
    checking: check.pending,
    askAgain: () => setRound((value) => value + 1)
  };
}
