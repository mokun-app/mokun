/**
 * One side of the compare view: the page staged and loaded like the preview's
 * own frame (`use-design-frame-loader.ts`, so it loads again when the file
 * changes), with no select, comment or edit mode. What its agent reports only
 * keeps the two sides in step.
 */

import { useCallback, useRef } from "react";
import type { DesignPreviewAgentMessage } from "@mokun/runtime/design-preview-agent";
import { designFrameLoad } from "../domain/design-frame-url.js";
import type { DesignFramePoster } from "../features/design/DesignPreviewFrame.js";
import type { CompareSide, CompareSync } from "../features/design/design-compare-sync.js";
import { useFrameLoader, type DesignFramePort } from "./use-design-frame-loader.js";

export interface DesignComparePage {
  sessionId: string;
  ref: string;
  title?: string | undefined;
  modifiedAt?: number | undefined;
}

export interface DesignCompareFrameInput {
  port: DesignFramePort | undefined;
  connectionId: string | null;
  page: DesignComparePage;
  side: CompareSide;
  sync: CompareSync;
  onEscape: () => void;
  onZoomKey: (key: Extract<DesignPreviewAgentMessage, { type: "zoomKey" }>["key"]) => void;
}

export interface DesignCompareFrame {
  src: string | null;
  error: string | null;
  reload: () => void;
  onAgentMessage: (message: DesignPreviewAgentMessage) => void;
  onPoster: (post: DesignFramePoster | null) => void;
}

const nothing = (): undefined => undefined;

export function useDesignCompareFrame(input: DesignCompareFrameInput): DesignCompareFrame {
  const { modifiedAt, sessionId, ref } = input.page;
  const loader = useFrameLoader(
    {
      port: input.port,
      connectionId: input.connectionId,
      page: { sessionId, ref, ...(modifiedAt === undefined ? {} : { modifiedAt }) },
      version: null
    },
    nothing
  );
  const desired = useRef(input);
  desired.current = input;
  const loaded = useRef(loader);
  loaded.current = loader;
  const onAgentMessage = useCallback((message: DesignPreviewAgentMessage): void => {
    const { sync, side, onEscape, onZoomKey } = desired.current;
    const { state, clearReadyTimer, setError, reload } = loaded.current;
    switch (message.type) {
      case "ready": {
        const load = designFrameLoad(message.url);
        if (state.expected.current === null) return;
        // A link led elsewhere: this side compares the page it names, so that one comes back.
        if (load === null) {
          reload();
          return;
        }
        if (load !== state.expected.current) return;
        clearReadyTimer();
        setError(null);
        sync.ready(side);
        return;
      }
      case "scroll":
        sync.scrolled(side, message.share);
        return;
      case "deck":
        sync.deck(side, message.index, message.total);
        return;
      case "escape":
        onEscape();
        return;
      case "zoomKey":
        onZoomKey(message.key);
        return;
    }
  }, []);
  const onPoster = useCallback((post: DesignFramePoster | null): void => {
    desired.current.sync.attach(desired.current.side, post);
  }, []);
  return {
    src: loader.src,
    error: loader.error,
    reload: loader.reload,
    onAgentMessage,
    onPoster
  };
}
