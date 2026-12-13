/**
 * What a design viewer shows when the user sends something from it: the
 * earlier version on screen, a deck's slide, a film's moment, the device
 * preset. It rides on every element reference and every preview request
 * (`view` of `admitDesignElementReference` / `requestDesignAction`), so
 * "this", "slide 4" and "on mobile" resolve without the user explaining. The
 * runtime validates and words it (`design/design-view-state.ts`); this only
 * reads the facts the viewer already holds. Pure.
 */

import type { DesignDeckPosition } from "./design-presenter.js";
import { motionSceneAt, type DesignMotionState } from "./design-motion.js";
import { DESIGN_DEVICE_SIZES, devicePreset, type DesignDevice } from "./design-zoom.js";

/** The wire shape of `view`; each field is absent when the viewer shows nothing of it. */
export interface DesignViewState {
  /** Run id of the earlier version on screen. */
  version?: string;
  slide?: { index: number; total?: number };
  motion?: { time: number; scene?: string };
  device?: { name: string; width?: number; height?: number };
}

/** The facts of one viewer, as its hooks hold them. */
export interface DesignViewSource {
  /** The earlier version on screen (a run id); null: the current page. */
  version: string | null;
  deck: DesignDeckPosition | null;
  motion: DesignMotionState | null;
  device: DesignDevice;
}

/** The view to send; undefined when the viewer shows nothing worth saying (the plain current page). */
export function designViewState(source: DesignViewSource): DesignViewState | undefined {
  const preset = devicePreset(source.device);
  const view: DesignViewState = {
    ...(source.version ? { version: source.version } : {}),
    ...(source.deck ? { slide: { index: source.deck.index, total: source.deck.total } } : {}),
    ...(source.motion
      ? {
          motion: {
            time: source.motion.time,
            ...optionalScene(motionSceneAt(source.motion, source.motion.time))
          }
        }
      : {}),
    ...(preset ? { device: devicePreview(preset) } : {})
  };
  return Object.keys(view).length > 0 ? view : undefined;
}

function devicePreview(
  preset: Exclude<DesignDevice, "fit">
): NonNullable<DesignViewState["device"]> {
  const { width, height } = DESIGN_DEVICE_SIZES[preset];
  return { name: preset, width, height };
}

const optionalScene = (scene: string | undefined): { scene?: string } => (scene ? { scene } : {});
