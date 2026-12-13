/**
 * A slide's picture in the slide strip: a 16:9 box that asks for its picture
 * once it is near the strip's visible part and shows a neutral placeholder
 * until it arrives (or for good when there is none).
 */

import { useEffect, useRef, useState, type JSX } from "react";
import type { DeckSlidePictures } from "../../app/use-design-deck-thumbnails.js";
import type { DesignDeckSlide } from "../../domain/design-presenter.js";
import { paletteFor, radii, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

/**
 * How far outside the strip a row still counts as near.
 * @provenance design — about one row of margin, so the next picture is on its way as the list scrolls.
 */
const NEAR_PX = 120;

export function DesignSlideThumb(props: {
  mode: ThemeMode;
  slide: DesignDeckSlide;
  pictures: DeckSlidePictures;
}): JSX.Element {
  const { mode, slide, pictures } = props;
  const palette = paletteFor(mode);
  const box = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = box.current;
    if (near || !element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: `${NEAR_PX}px 0px` }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  const { request } = pictures;
  useEffect(() => {
    if (near) request(slide);
  }, [near, request, slide]);
  const url = pictures.get(slide);
  return (
    <div
      ref={box}
      aria-hidden="true"
      style={{
        width: "100%",
        aspectRatio: "16 / 9",
        borderRadius: radii.control,
        overflow: "hidden",
        background: withAlpha(palette.inkMuted, 0.12),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        boxSizing: "border-box"
      }}
    >
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : null}
    </div>
  );
}
