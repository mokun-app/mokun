/**
 * Spoken status of the Providers pane for screen readers: a change is said
 * once and politely ("OpenRouter: key works, 212 models"), an error at once.
 * Nothing here is drawn.
 */

import type { JSX } from "react";
import { useCallback, useState } from "react";

const VISUALLY_HIDDEN = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap"
} as const;

export interface Announcer {
  /** `urgent`: an error, said at once. */
  announce: (text: string, urgent?: boolean) => void;
  element: JSX.Element;
}

export function useAnnouncer(): Announcer {
  const [polite, setPolite] = useState({ text: "", n: 0 });
  const [urgent, setUrgent] = useState({ text: "", n: 0 });
  const announce = useCallback((text: string, isUrgent = false) => {
    const set = isUrgent ? setUrgent : setPolite;
    set((current) => ({ text, n: current.n + 1 }));
  }, []);
  return {
    announce,
    element: (
      <div style={VISUALLY_HIDDEN}>
        <div key={`polite-${polite.n}`} role="status" aria-live="polite">
          {polite.text}
        </div>
        <div key={`urgent-${urgent.n}`} aria-live="assertive" aria-atomic="true">
          {urgent.text}
        </div>
      </div>
    )
  };
}
