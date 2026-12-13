/**
 * The view a viewer shows, read at the moment something is sent from it
 * (`domain/design-view-state.ts`). The Design preview and the chat Canvas
 * create their frame after the hooks that send (the select mode, the preview
 * requests), so the sources are tracked on every render and read later.
 */

import { useMemo, useRef } from "react";
import {
  designViewState,
  type DesignViewSource,
  type DesignViewState
} from "../domain/design-view-state.js";

/** The view shown now; undefined when it says nothing. */
export type DesignViewReader = () => DesignViewState | undefined;

export interface DesignViewTracker {
  /** One stable function: reads what the last `track` was given. */
  read: DesignViewReader;
  /** Called on every render with what the viewer shows. */
  track: (source: DesignViewSource) => void;
}

const NOTHING_SHOWN: DesignViewSource = { version: null, deck: null, motion: null, device: "fit" };

export function useDesignView(): DesignViewTracker {
  const latest = useRef<DesignViewSource>(NOTHING_SHOWN);
  return useMemo(
    () => ({
      read: () => designViewState(latest.current),
      track: (source) => {
        latest.current = source;
      }
    }),
    []
  );
}
