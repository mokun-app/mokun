/**
 * The film's transport as the preview pane draws it: the page agent's state and the way to move
 * it, plus the page's open comments that carry a moment as marks on the scrubber. A mark seeks
 * (the bar does that) and brings the page panel, when it is open, to its Comments.
 */

import type { DesignMotionTransport } from "../domain/design-motion.js";
import { filmMarks } from "../features/design/design-comment-status.js";
import type { DesignComments } from "./use-design-comments.js";
import type { DesignFrame } from "./use-design-frame.js";
import type { DesignPagePanel } from "./use-design-page-panel.js";

export function filmTransport(
  frame: Pick<DesignFrame, "motion" | "motionGo">,
  comments: Pick<DesignComments, "pins" | "detached">,
  panel: Pick<DesignPagePanel, "shown" | "setTab">
): DesignMotionTransport | null {
  if (!frame.motion) return null;
  return {
    state: frame.motion,
    onGo: frame.motionGo,
    marks: filmMarks(comments.pins.pins, comments.detached),
    onMark: () => {
      if (panel.shown) panel.setTab("comments");
    }
  };
}
