/**
 * The transcript's stage inside the chat column: the timeline with the find card floating over
 * its top-trailing edge, and the surface / MCP-app / file-link contexts the rows read.
 */

import { useRef, type JSX } from "react";
import type { ChatStoreView } from "../../application/chat-store.js";
import type { SubAgentView } from "../../domain/sub-agents.js";
import { layers, type ThemeMode } from "../../ui/theme/tokens.js";
import { ChatSurfaceContext } from "./chat-surface.js";
import { ProseFaceContext, proseFaceFor } from "./prose-face.js";
import { ChatTimeline } from "./ChatTimeline.js";
import { FileLinkOpenerContext } from "./markdown-file-link.js";
import { McpAppHostContext } from "./mcp-app-host.js";
import type { MessageActionHandlers } from "./MessageRows.js";
import type { StreamRevealMode } from "./StreamingAnswer.js";
import { TranscriptFindBar } from "./TranscriptFindBar.js";
import { useFindHighlight } from "./use-find-highlight.js";
import type { useTranscriptFind } from "./use-transcript-find.js";

export interface ChatTranscriptStageProps {
  mode: ThemeMode;
  view: ChatStoreView;
  find: ReturnType<typeof useTranscriptFind>;
  surface: "chat" | "code";
  actions: MessageActionHandlers | undefined;
  revealMode: StreamRevealMode;
  readAloudAvailable: boolean;
  activeSubAgents: SubAgentView[];
  onLoadOlder: (() => Promise<void>) | undefined;
  sentCount: number;
}

export function ChatTranscriptStage({
  mode,
  view,
  find,
  surface,
  actions,
  revealMode,
  readAloudAvailable,
  activeSubAgents,
  onLoadOlder,
  sentCount
}: ChatTranscriptStageProps): JSX.Element {
  const stage = useRef<HTMLDivElement>(null);
  useFindHighlight(stage, find.open ? find.query : "");
  return (
    <div ref={stage} data-timeline-stage style={{ flex: 1, minHeight: 0, position: "relative" }}>
      {find.open ? (
        // Swift: floating find card over the transcript's top-trailing edge.
        <div
          style={{
            position: "absolute",
            top: 10,
            left: 16,
            right: 16,
            zIndex: layers.content,
            display: "flex",
            justifyContent: "flex-end",
            pointerEvents: "none"
          }}
        >
          <div style={{ pointerEvents: "auto", width: "min(420px, 100%)" }}>
            <TranscriptFindBar
              mode={mode}
              query={find.query}
              matchCount={find.matchCount}
              activeIndex={find.index}
              onQueryChange={find.setQuery}
              onNext={() => find.step(1)}
              onPrevious={() => find.step(-1)}
              onDismiss={find.dismiss}
            />
          </div>
        </div>
      ) : null}
      <ChatSurfaceContext.Provider value={surface}>
        <ProseFaceContext.Provider value={proseFaceFor(surface)}>
          <McpAppHostContext.Provider value={actions?.mcpApp ?? null}>
            <FileLinkOpenerContext.Provider value={actions?.openFileLink ?? null}>
              <ChatTimeline
                // Scroll position, pinning and a pending outline jump belong to one chat.
                key={view.focusedSessionId ?? ""}
                mode={mode}
                messages={view.stream.messages}
                liveTurn={view.stream.liveTurn}
                streamingText={view.stream.streamingText}
                streamingReasoning={view.stream.streamingReasoning}
                focusMessageId={find.focusMessageId}
                sessionId={view.focusedSessionId}
                streamRevealMode={revealMode}
                readAloudAvailable={readAloudAvailable}
                activeSubAgents={activeSubAgents}
                outline={view.stream.scalars.conversationOutline}
                olderAvailable={view.stream.transcriptOlderAvailable}
                onLoadOlder={onLoadOlder}
                sentCount={sentCount}
                {...(actions ? { actions: actions } : {})}
              />
            </FileLinkOpenerContext.Provider>
          </McpAppHostContext.Provider>
        </ProseFaceContext.Provider>
      </ChatSurfaceContext.Provider>
    </div>
  );
}
