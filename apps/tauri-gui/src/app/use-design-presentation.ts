/**
 * How the Design preview draws the page: the device preset and the zoom
 * (`contracts/design-preview-devices.json`) and the layout the slot gives the
 * page now. Presentation only — nothing is stored or decided here.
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

export function useDesignPresentation(): DesignPresentation {
  const [device, setDevice] = useState<DesignDevice>("fit");
  const [zoom, setZoomState] = useState<DesignZoom>("fit");
  const setZoom = useCallback((next: DesignZoom) => setZoomState(clampZoom(next)), []);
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
