/**
 * The handle of a new agent follows its title until the person types one: the runtime's
 * `suggestAgentName` answers (valid, ASCII, unique among the agents the project sees), asked a
 * moment after the title stopped changing. An answer that cannot be had leaves the handle as it
 * was; typing one by hand always works.
 */

import { useEffect, useState } from "react";
import type { AgentDraft } from "../../domain/agent-editor.js";
import { useDebouncedAsync } from "./use-debounced-async.js";

export function useSuggestedHandle(
  draft: Pick<AgentDraft, "isNew" | "handleEdited" | "title" | "handle">,
  adopt: (handle: string) => void,
  suggest: (title: string) => Promise<string | null>
): { askAgain: () => void } {
  // Bumped to ask again for the same title (the handle it got was taken meanwhile).
  const [round, setRound] = useState(0);
  const title = draft.title.trim();
  const follows = draft.isNew && !draft.handleEdited;
  const answer = useDebouncedAsync(follows && title !== "" ? `${round}\u0000${title}` : null, () =>
    suggest(title)
  );

  useEffect(() => {
    if (answer.value !== null && follows) adopt(answer.value);
  }, [answer.value]);

  // A cleared title clears the handle that followed it.
  useEffect(() => {
    if (follows && title === "" && draft.handle !== "") adopt("");
  }, [follows, title]);

  return { askAgain: () => setRound((value) => value + 1) };
}
