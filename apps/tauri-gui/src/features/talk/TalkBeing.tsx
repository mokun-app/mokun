/**
 * The being: the apricot orb that is the face of talk mode. Mirrors Swift
 * `MokunGUIKit/TalkBeing.swift`; the phase comes from the runtime, `level` (0…1,
 * RMS of the playing audio) drives the shape while it speaks. Motion is CSS on
 * transform / opacity in `talk-being.css`; reduced motion holds the pose.
 */

import type { CSSProperties, JSX } from "react";
import { normalizeTalkLevel, talkBeingPose, type TalkBeingPhase } from "../../domain/talk-being.js";
import { uiText } from "../../i18n/ui-text.js";
import "./talk-being.css";

export interface TalkBeingProps {
  readonly phase: TalkBeingPhase;
  /** RMS of the audio that is playing, 0…1. Without it a speaking being uses a gentle rhythm of its own. */
  readonly level?: number;
  /** Orb diameter in px: about 210 on a desktop window. */
  readonly size?: number;
}

function phaseLabel(phase: TalkBeingPhase): string {
  switch (phase) {
    case "idle":
      return uiText("talk.being.idle");
    case "listening":
      return uiText("talk.being.listening");
    case "thinking":
      return uiText("talk.being.thinking");
    case "speaking":
      return uiText("talk.being.speaking");
    case "interrupted":
      return uiText("talk.being.interrupted");
  }
}

export function TalkBeing({ phase, level, size = 210 }: TalkBeingProps): JSX.Element {
  const pose = talkBeingPose(phase);
  const live = phase === "speaking" ? normalizeTalkLevel(level) : undefined;
  const style = {
    "--tb-size": `${size}px`,
    "--tb-eye-h": pose.eyeHeight,
    "--tb-eye-lift": pose.eyeLift,
    "--tb-scale": pose.scale,
    ...(live === undefined ? {} : { "--tb-level": live })
  } as CSSProperties;
  const rings = phase === "listening" || phase === "interrupted";
  return (
    <div
      className="cx-being"
      data-phase={phase}
      data-level={live === undefined ? undefined : "live"}
      role="img"
      aria-label={phaseLabel(phase)}
      style={style}
    >
      {rings && (
        <>
          <span className="cx-being-ring" />
          <span className="cx-being-ring cx-being-ring-late" />
        </>
      )}
      <div className="cx-being-pose">
        <div className="cx-being-tilt">
          <div className="cx-being-body">
            <div className="cx-being-shape">
              <span className="cx-being-sheen" />
            </div>
            <div className="cx-being-eyes">
              <span className="cx-being-look">
                <span className="cx-being-eye" />
              </span>
              <span className="cx-being-look">
                <span className="cx-being-eye" />
              </span>
            </div>
          </div>
        </div>
      </div>
      {phase === "thinking" && (
        <>
          <span className="cx-being-bubble cx-being-bubble-1" />
          <span className="cx-being-bubble cx-being-bubble-2" />
          <span className="cx-being-bubble cx-being-bubble-3" />
        </>
      )}
    </div>
  );
}
