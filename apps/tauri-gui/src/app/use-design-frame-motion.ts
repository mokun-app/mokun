/**
 * A motion page's film in the Design preview frame (`use-design-frame.ts`):
 * what the page agent last reported, and the commands that move it. A drag
 * seeks far faster than the page can paint, so only the last seek of a frame
 * is sent; a play or pause goes after the seek it follows.
 */

import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { DesignPreviewMotionCommand } from "@mokun/runtime/design-preview-agent";
import { sameMotionState, type DesignMotionState } from "../domain/design-motion.js";
import type { DesignFramePoster } from "../features/design/DesignPreviewFrame.js";
import { createFrameCoalescer } from "../ui/primitives/frame-coalescer.js";

export interface DesignFrameMotion {
  /** The film as the page reports it; null for other pages and while loading. */
  motion: DesignMotionState | null;
  /** The page's report (only the film's fields are kept); an unchanged film is not a new state. */
  report: (state: DesignMotionState) => void;
  /** A new document knows no film until it reports one. */
  clear: () => void;
  go: (command: DesignPreviewMotionCommand) => void;
}

export function useDesignFrameMotion(post: RefObject<DesignFramePoster | null>): DesignFrameMotion {
  const [motion, setMotion] = useState<DesignMotionState | null>(null);
  const seek = useMemo(
    () =>
      createFrameCoalescer<number>((time) =>
        post.current?.({ type: "motionGo", command: "seek", time })
      ),
    [post]
  );
  useEffect(() => () => seek.cancel(), [seek]);
  const go = useCallback(
    (command: DesignPreviewMotionCommand): void => {
      if (command.command === "seek") {
        seek.push(command.time);
        return;
      }
      seek.flush();
      post.current?.({ type: "motionGo", ...command });
    },
    [seek, post]
  );
  const report = useCallback((reported: DesignMotionState): void => {
    const { duration, scenes, time, playing } = reported;
    const state = { duration, scenes, time, playing };
    setMotion((prev) => (sameMotionState(prev, state) ? prev : state));
  }, []);
  const clear = useCallback((): void => setMotion(null), []);
  return useMemo(() => ({ motion, report, clear, go }), [motion, report, clear, go]);
}
