/**
 * Seam between the rail and the tool messages behind it. A rail step carries
 * only its scalars; the expand body (`presentation.detail`, diff) rides the
 * tool message with the same `toolCallId`. The provider indexes the visible
 * transcript once per messages array, and offers the fetch that returns an
 * output or failure the light wire cut (`fetchMessageDetails`).
 */

import { createContext, useContext, useMemo, type JSX, type ReactNode } from "react";
import type { ChatMessage } from "../../domain/presentation.js";

/** The whole texts `fetchMessageDetails` returns for a tool row. */
export interface StepFullText {
  output?: string | null;
  failure?: string | null;
  diff?: string | null;
}

export type FetchStepFullText = (messageId: string) => Promise<StepFullText | null>;

export interface StepDetailHost {
  messageFor: (toolCallId: string) => ChatMessage | null;
  fetchFull: FetchStepFullText | null;
}

const StepDetailContext = createContext<StepDetailHost | null>(null);

export function useStepDetailHost(): StepDetailHost | null {
  return useContext(StepDetailContext);
}

export function StepDetailProvider({
  messages,
  fetchFull,
  children
}: {
  messages: ReadonlyArray<ChatMessage>;
  fetchFull?: FetchStepFullText | undefined;
  children: ReactNode;
}): JSX.Element {
  const byCall = useMemo(() => {
    const index = new Map<string, ChatMessage>();
    for (const message of messages) {
      if (message.role === "tool" && message.toolCallId) index.set(message.toolCallId, message);
    }
    return index;
  }, [messages]);
  const host = useMemo<StepDetailHost>(
    () => ({ messageFor: (id) => byCall.get(id) ?? null, fetchFull: fetchFull ?? null }),
    [byCall, fetchFull]
  );
  return <StepDetailContext.Provider value={host}>{children}</StepDetailContext.Provider>;
}
