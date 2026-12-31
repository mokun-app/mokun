/**
 * Live streaming answer chrome — applies `StreamingMarkdownReveal` pacing then
 * renders through the same `MarkdownRenderer` as committed assistant rows.
 */

import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { paletteFor, typeScale, type ThemeMode } from "../../ui/theme/tokens.js";
import { chatGutter } from "./chat-gutter.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import {
  advanceStreamingBlocks,
  paintIntervalMs,
  type StreamingBlocks
} from "./streaming-markdown-blocks.js";
import {
  SNAP_REVEAL_THRESHOLD,
  atomicBlockEnd,
  commonPrefix,
  smoothRevealStep,
  visibleTarget,
  withUnfinishedLinkAsLabel
} from "./streaming-markdown-reveal.js";

export type StreamRevealMode = "smooth" | "instant";

/**
 * Settled blocks stay memoized; only the growing tail is re-parsed per paint, and the split
 * resumes from the last boundary instead of rescanning the text.
 */
function useStreamingBlocks(text: string): { readonly current: StreamingBlocks } {
  const blocksRef = useRef<StreamingBlocks | null>(null);
  blocksRef.current = useMemo(() => advanceStreamingBlocks(blocksRef.current, text), [text]);
  return blocksRef as { readonly current: StreamingBlocks };
}

export function StreamingAnswer({
  mode,
  text,
  revealMode = "smooth",
  fontSize,
  final = false,
  onRevealed
}: {
  mode: ThemeMode;
  text: string;
  revealMode?: StreamRevealMode;
  fontSize?: number;
  /** The stream has ended: reveal to the full text, nothing is held back as unfinished. */
  final?: boolean;
  /** Whether the painted text has caught up with the target; reported after each paint. */
  onRevealed?: (revealed: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const target = useMemo(() => (final ? text : visibleTarget(text)), [text, final]);
  const visibleRef = useRef("");
  const paintedAt = useRef(0);
  const [visible, setVisible] = useState("");
  const proseSize = fontSize ?? typeScale.chatBase;
  const painted = withUnfinishedLinkAsLabel(visible);
  const blocksRef = useStreamingBlocks(painted);

  useEffect(() => {
    onRevealed?.(visible.length >= target.length);
  }, [visible, target, onRevealed]);

  useEffect(() => {
    if (revealMode === "instant") {
      visibleRef.current = target;
      setVisible(target);
      return;
    }

    let current = visibleRef.current;
    if (!target.startsWith(current)) {
      current = commonPrefix(current, target);
      visibleRef.current = current;
      setVisible(current);
    }

    if (target.length - current.length >= SNAP_REVEAL_THRESHOLD) {
      visibleRef.current = target;
      setVisible(target);
      return;
    }

    if (current.length >= target.length) {
      if (current !== target) {
        visibleRef.current = target;
        setVisible(target);
      }
      return;
    }

    let cancelled = false;
    let raf = 0;
    let last = performance.now();

    const tick = (now: number): void => {
      if (cancelled) return;
      const elapsed = Math.min(0.05, (now - last) / 1000);
      last = now;
      let cur = visibleRef.current;
      if (cur.length >= target.length) {
        if (cur !== target) {
          visibleRef.current = target;
          setVisible(target);
        }
        return;
      }
      let step = smoothRevealStep(target.length - cur.length, elapsed);
      const atomic = atomicBlockEnd(target, cur.length);
      if (atomic != null && atomic > cur.length) {
        step = Math.max(step, atomic - cur.length);
      }
      cur = target.slice(0, Math.min(target.length, cur.length + step));
      visibleRef.current = cur;
      // Reveal state is committed at most this often; the cursor advances every frame.
      const interval = paintIntervalMs(blocksRef.current);
      if (cur.length >= target.length || now - paintedAt.current >= interval) {
        paintedAt.current = now;
        setVisible(cur);
      }
      if (cur.length < target.length) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [target, revealMode]);

  return (
    <div
      aria-hidden="true"
      data-role="streaming-answer"
      style={{ padding: `4px ${chatGutter.rowHorizontal}px`, color: palette.ink }}
    >
      <MarkdownRenderer
        mode={mode}
        text={painted}
        fontSize={proseSize}
        blocks={blocksRef.current}
      />
    </div>
  );
}
