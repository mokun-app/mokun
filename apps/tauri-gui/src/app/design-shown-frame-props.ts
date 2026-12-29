import type { DesignPreviewFrameProps } from "../features/design/DesignPreviewFrame.js";
import type { DesignFrame } from "./use-design-frame.js";
import type { DesignPreviews } from "./use-design-previews.js";

/** The native frame's props: the page (or the draft being written); it stays mounted under an open board. */
export function shownFrameProps(args: {
  selected: { ref: string } | null | undefined;
  draft: { ref: string } | null;
  page: { title?: string | undefined } | null | undefined;
  frame: Pick<DesignFrame, "src" | "onAgentMessage" | "onPoster">;
  device: DesignPreviewFrameProps["device"];
  zoom: DesignPreviewFrameProps["zoom"];
  picking: boolean;
  onLayout: NonNullable<DesignPreviewFrameProps["onLayout"]>;
  overlay: NonNullable<DesignPreviewFrameProps["overlay"]> | null;
  focus: DesignPreviews["focus"];
}): Omit<DesignPreviewFrameProps, "mode"> | null {
  const { selected, draft, page, frame } = args;
  if (!(selected || draft)) return null;
  return {
    src: frame.src,
    title: draft ? draft.ref : (page?.title ?? selected?.ref ?? ""),
    device: args.device,
    zoom: args.zoom,
    picking: args.picking,
    drafting: draft !== null,
    onAgentMessage: frame.onAgentMessage,
    onPoster: frame.onPoster,
    onLayout: args.onLayout,
    overlay: args.overlay,
    focus: args.focus
  };
}
