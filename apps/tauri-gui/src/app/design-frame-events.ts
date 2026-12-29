/**
 * What the shown page reports to the Design tab (picks, keys, followed links) and which part of the
 * view answers each report.
 */

import type { DesignPreviewZoomKey } from "@mokun/runtime/design-preview-agent";
import type { DesignFrameInput } from "./use-design-frame.js";
import type { useDesignActionGate } from "./use-design-live-views.js";
import type { useDesignRefine } from "./use-design-refine.js";
import type { DesignSelect } from "./use-design-select.js";
import type { useDesignShownPage } from "./use-design-shown-page.js";
import { applyModeLetter } from "./use-design-mode-shortcut.js";
import { stepHistory } from "./use-design-history-shortcut.js";

export function designFrameEvents(input: {
  select: DesignSelect;
  picks: ReturnType<typeof useDesignActionGate>;
  captureMoment: () => void;
  refine: Pick<ReturnType<typeof useDesignRefine>, "history">;
  versions: { showCurrent: () => void };
  shown: Pick<ReturnType<typeof useDesignShownPage>, "follow">;
  zoomKey: (key: DesignPreviewZoomKey) => void;
  escape: () => void;
}): Pick<
  DesignFrameInput,
  | "onPicked"
  | "onSelectionEmptied"
  | "onDeselected"
  | "onPickRefused"
  | "onEscape"
  | "onZoomKey"
  | "onHistoryKey"
  | "onPageKey"
  | "onFollow"
> {
  const { select, picks } = input;
  return {
    onPicked: (message) => {
      input.captureMoment();
      picks.adoptPicked(message);
    },
    onSelectionEmptied: picks.selectionEmptied,
    onDeselected: picks.deselected,
    onPickRefused: picks.refuse,
    onEscape: input.escape,
    onZoomKey: input.zoomKey,
    onHistoryKey: (direction) => stepHistory(input.refine.history, direction),
    onPageKey: (letter) => applyModeLetter(select.setMode, letter),
    // A link shows the current file: an earlier version on screen ends with it.
    onFollow: (ref) => {
      input.versions.showCurrent();
      input.shown.follow(ref);
    }
  };
}
