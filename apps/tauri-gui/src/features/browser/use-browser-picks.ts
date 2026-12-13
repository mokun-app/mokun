/**
 * The two ways to reference the page in the chat: the element picker (hover
 * highlights in the frame, a press picks) and the area picker (a dragged
 * rectangle, `browserPanePick` `region`). Both land as composer attachments
 * through `onPicked`; the area also brings its cropped image.
 */

import { useEffect, useRef, useState } from "react";
import type { DevtoolsList } from "../../domain/browser-devtools.js";
import type { PointRect } from "../../domain/browser-pane-pointer.js";
import type { BrowserPaneUserInput } from "../../domain/browser-pane.js";
import { isRecord } from "../../domain/is-record.js";
import { uiText } from "../../i18n/ui-text.js";
import type { BrowserPanePort } from "./browser-pane-port.js";

export type BrowserPickAdopter = (result: unknown) => { ok: true } | { ok: false; reason: string };

export interface BrowserPicks {
  picking: boolean;
  areaPicking: boolean;
  setPicking: (next: boolean) => void;
  setAreaPicking: (next: boolean) => void;
  /** Routes page input: a press while picking picks instead of reaching the page. */
  route: (event: BrowserPaneUserInput, pass: (event: BrowserPaneUserInput) => void) => void;
  pickArea: (area: PointRect) => void;
  /** A DevTools row as a composer attachment, like a picked element. */
  pickRow: (row: { list: DevtoolsList; seq: number; tabId?: string }) => void;
  /** Escape: cancels a running pick; true = there was one. */
  cancel: () => boolean;
}

export function useBrowserPicks(
  port: BrowserPanePort,
  scalarPicking: boolean,
  sessionId: string | null,
  adopt: BrowserPickAdopter | undefined,
  setError: (reason: string | null) => void,
  afterAdopted: () => void
): BrowserPicks {
  // Optimistic until the runtime's `picking` scalar catches up.
  const [pickRequest, setPickRequest] = useState<boolean | null>(null);
  const [areaPicking, setAreaPickingState] = useState(false);
  const swallowUp = useRef(false);
  const picking = pickRequest ?? scalarPicking;
  useEffect(() => {
    setPickRequest(null);
    setAreaPickingState(false);
  }, [sessionId]);

  const adoptResult = (result: unknown, leaveFullScreen = true): void => {
    const adopted = adopt?.(result) ?? {
      ok: false as const,
      reason: uiText("browser.pane.noReferences")
    };
    if (!adopted.ok) setError(adopted.reason);
    else if (leaveFullScreen) afterAdopted();
  };
  const setPicking = (next: boolean): void => {
    setError(null);
    setAreaPickingState(false);
    setPickRequest(next);
    void port.setPicking(next).then((reply) => {
      setPickRequest(null);
      if (!reply.ok && next) setError(reply.reason);
    });
  };
  const pickAt = (x: number, y: number): void => {
    setPickRequest(false);
    void port.pickElement(x, y).then((result) => {
      setPickRequest(null);
      adoptResult(result);
    });
  };
  return {
    picking,
    areaPicking,
    setPicking,
    setAreaPicking: (next) => {
      setError(null);
      if (next && picking) setPicking(false);
      setAreaPickingState(next);
    },
    route: (event, pass) => {
      const left = (event.kind === "down" || event.kind === "click") && event.button !== "right";
      if (picking && left) {
        swallowUp.current = event.kind === "down";
        pickAt(event.x, event.y);
      } else if (swallowUp.current && event.kind === "up") swallowUp.current = false;
      else pass(event);
    },
    pickRow: (row) => {
      setError(null);
      void port.pickRow(row).then((result) => adoptResult(result));
    },
    pickArea: (area) => {
      setAreaPickingState(false);
      void port.pickRegion(area).then((result) => {
        adoptResult(result);
        // The cropped image arrives next to the reference.
        if (isRecord(result) && result.image !== undefined) adoptResult(result.image, false);
      });
    },
    cancel: () => {
      if (areaPicking) setAreaPickingState(false);
      else if (picking) setPicking(false);
      else return false;
      return true;
    }
  };
}
