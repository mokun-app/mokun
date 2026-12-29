/**
 * The shown page's native frame and what hangs on it: the agent's events, the
 * generating stage's facts, History (which reloads the frame after a restore)
 * and the overlay drawn over the page.
 */

import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { designFrameEvents } from "./design-frame-events.js";
import { reloadAfterRestore } from "./design-linked-writes.js";
import type { useDesignMoments } from "./design-moment-clock.js";
import { useDesignOverlay } from "./design-select-overlay.js";
import type { DesignComments } from "./use-design-comments.js";
import { frameEditingProps, type DesignEdit } from "./use-design-edit.js";
import { useDesignFrame, type DesignFramePort } from "./use-design-frame.js";
import {
  useDesignGenerating,
  type useDesignActionGate,
  type useDesignWaits
} from "./use-design-live-views.js";
import type { useDesignMotionMoments } from "./use-design-motion.js";
import type { useDesignRefine } from "./use-design-refine.js";
import { selectFrameProps, type DesignSelect } from "./use-design-select.js";
import type { useDesignShownPage } from "./use-design-shown-page.js";

export function useDesignPreviewFrame(at: {
  chatStore: ChatStore;
  theme: ThemeMode;
  project: ChatProjectSummary | null;
  port: DesignFramePort | undefined;
  connectionId: string | null;
  shown: ReturnType<typeof useDesignShownPage>;
  working: boolean;
  select: DesignSelect;
  comments: DesignComments;
  edits: DesignEdit;
  refine: ReturnType<typeof useDesignRefine>;
  waits: ReturnType<typeof useDesignWaits>;
  picks: ReturnType<typeof useDesignActionGate>;
  moments: ReturnType<typeof useDesignMoments>;
  motionMoments: ReturnType<typeof useDesignMotionMoments>;
  zoomKey: Parameters<typeof designFrameEvents>[0]["zoomKey"];
  /** Esc typed into the page. */
  escape: () => void;
}) {
  const { shown, select, comments, edits, refine, waits, project } = at;
  const frame = useDesignFrame({
    port: at.port,
    connectionId: at.connectionId,
    page: shown.page,
    version: waits.versions.shown,
    ...selectFrameProps(select),
    markers: comments.markers,
    selection: select.selection?.target.anchor.selector ?? select.outlined,
    ...frameEditingProps(edits),
    ...refine.frameProps,
    draft: waits.draft,
    onPainted: at.moments.painted,
    syncEpoch: select.syncEpoch,
    ...designFrameEvents({
      select,
      picks: at.picks,
      captureMoment: at.motionMoments.capture,
      refine,
      versions: waits.versions,
      shown,
      zoomKey: at.zoomKey,
      escape: at.escape
    })
  });
  const generating = useDesignGenerating(
    at.chatStore,
    project !== null,
    at.working,
    waits.draft,
    frame.src,
    project?.design?.outputType
  );
  refine.bindReload(frame.reload);
  at.motionMoments.track(frame.motion);
  const versions = reloadAfterRestore(waits.versions, frame.reload, shown.linked);
  const overlay = useDesignOverlay({
    theme: at.theme,
    select,
    comments,
    edits,
    moments: at.motionMoments,
    live: frame.selectionRect,
    refine,
    versions
  });
  return { frame, generating, versions, overlay };
}
