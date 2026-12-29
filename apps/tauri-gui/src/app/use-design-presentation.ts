/**
 * How the Design preview draws the page: the device preset and the zoom
 * (`contracts/design-preview-devices.json`) and the layout the slot gives the
 * page now. Presentation only — each design keeps its choice while the app
 * runs; nothing is stored or decided here.
 */

import { useCallback, useState } from "react";
import {
  clampZoom,
  effectiveScale,
  type DesignDevice,
  type DesignFrameLayout,
  type DesignZoom
} from "../domain/design-zoom.js";

export interface DesignPresentation {
  device: DesignDevice;
  setDevice: (device: DesignDevice) => void;
  zoom: DesignZoom;
  setZoom: (zoom: DesignZoom) => void;
  /** The layout as last drawn, for the zoom label; undefined before the first. */
  drawnLayout: DesignFrameLayout | undefined;
  drawnScale: number | undefined;
  onLayout: (layout: DesignFrameLayout) => void;
}

interface ViewChoice {
  device: DesignDevice;
  zoom: DesignZoom;
}

const DEFAULT_CHOICE: ViewChoice = { device: "fit", zoom: "fit" };

export function useDesignPresentation(designId: string | null): DesignPresentation {
  const [choices, setChoices] = useState<Readonly<Record<string, ViewChoice>>>({});
  const key = designId ?? "";
  const { device, zoom } = choices[key] ?? DEFAULT_CHOICE;
  const choose = useCallback(
    (next: Partial<ViewChoice>) =>
      setChoices((all) => ({ ...all, [key]: { ...(all[key] ?? DEFAULT_CHOICE), ...next } })),
    [key]
  );
  const setDevice = useCallback((next: DesignDevice) => choose({ device: next }), [choose]);
  const setZoom = useCallback((next: DesignZoom) => choose({ zoom: clampZoom(next) }), [choose]);
  const [drawnLayout, setDrawnLayout] = useState<DesignFrameLayout | undefined>(undefined);
  const onLayout = useCallback((next: DesignFrameLayout) => {
    setDrawnLayout(next);
  }, []);
  return {
    device,
    setDevice,
    zoom,
    setZoom,
    drawnLayout,
    drawnScale: drawnLayout ? effectiveScale(drawnLayout) : undefined,
    onLayout
  };
}
