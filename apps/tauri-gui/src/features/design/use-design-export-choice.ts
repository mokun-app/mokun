/**
 * The two-step choice of an export: a still format exports at once, a
 * recording asks for its length next (`videoDurationEntries`). The Design
 * preview's Share menu and the chat Canvas's Export menu both use it, so a
 * recording is asked the same way on both.
 */

import { useState } from "react";
import {
  isVideoExport,
  videoDurationParam,
  type DesignExportFormat,
  type DesignVideoExportFormat
} from "../../domain/design-export.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { videoDurationEntries } from "./design-preview-menus.js";

export interface DesignExportChoice {
  /** A format picked in the menu. */
  choose: (format: DesignExportFormat) => void;
  /** The recording's length menu while one is asked; null otherwise. */
  followUp: { entries: MenuEntry[]; onClose: () => void } | null;
}

/** `run` exports; `duration` (s) is set only for a recording with a chosen length. */
export function useDesignExportChoice(
  run: (format: DesignExportFormat, duration?: number) => void
): DesignExportChoice {
  // A recording's format, picked in the menu: its length is asked next.
  const [videoFormat, setVideoFormat] = useState<DesignVideoExportFormat | null>(null);
  return {
    choose: (format) => (isVideoExport(format) ? setVideoFormat(format) : run(format)),
    followUp: videoFormat
      ? {
          entries: videoDurationEntries(videoFormat, (duration) => {
            setVideoFormat(null);
            run(videoFormat, videoDurationParam(duration));
          }),
          onClose: () => setVideoFormat(null)
        }
      : null
  };
}
