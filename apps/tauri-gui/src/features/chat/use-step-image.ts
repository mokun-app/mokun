/**
 * The picture behind a rail step: prepare, read and close one preview handle,
 * and expose the bytes as a blob URL that is revoked when the ref changes or
 * the step collapses. A refusal (outside the chat's reach, gone, not an image,
 * no blob support) settles as `failed` — the step then keeps its text. A live
 * picture (`keepPrevious`) keeps showing its last frame until the next one is
 * ready, and a failed frame leaves it standing.
 */

import { useEffect, useRef, useState } from "react";
import { imageObjectUrl } from "../inspector/ArtifactPreview.js";
import type { StepImageHost } from "./step-image-host.js";

export type StepImageState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "failed" };

export function useStepImage(
  host: StepImageHost,
  ref: string,
  options: { keepPrevious?: boolean } = {}
): StepImageState {
  const keep = options.keepPrevious === true;
  const [state, setState] = useState<StepImageState>({ status: "loading" });
  const live = useRef<string | null>(null);
  const { loader, sessionId } = host;
  useEffect(
    () => () => {
      if (live.current) URL.revokeObjectURL(live.current);
    },
    []
  );
  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    if (!keep) setState({ status: "loading" });
    void (async () => {
      const handle = await loader.prepare(sessionId, ref);
      try {
        if (handle.kind !== "image") throw new Error("not an image");
        const payload = await loader.read(handle);
        url = imageObjectUrl(payload);
        if (!url) throw new Error("no blob support");
        if (cancelled) URL.revokeObjectURL(url);
        else if (keep) {
          const old = live.current;
          live.current = url;
          setState({ status: "ready", url });
          if (old) URL.revokeObjectURL(old);
        } else setState({ status: "ready", url });
      } finally {
        await loader.close(handle.previewId).catch(() => undefined);
      }
    })().catch(() => {
      if (!cancelled)
        setState((now) => (keep && now.status === "ready" ? now : { status: "failed" }));
    });
    return () => {
      cancelled = true;
      if (!keep && url) URL.revokeObjectURL(url);
    };
  }, [loader, sessionId, ref, keep]);
  return state;
}
