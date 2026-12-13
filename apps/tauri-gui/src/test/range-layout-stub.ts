/**
 * jsdom computes no layout and ships `Range` without `getClientRects` /
 * `getBoundingClientRect`. CodeMirror measures text through ranges on its
 * animation-frame measure pass, so editor tests stub them with empty rects
 * (the same "no layout" answer jsdom gives for elements).
 */

function emptyRect(): DOMRect {
  return {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({})
  };
}

export function installRangeLayoutStub(): void {
  if (typeof Range === "undefined") return;
  const proto = Range.prototype as Range & {
    getClientRects?: () => DOMRectList;
    getBoundingClientRect?: () => DOMRect;
  };
  if (typeof proto.getClientRects !== "function") {
    proto.getClientRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
  }
  if (typeof proto.getBoundingClientRect !== "function") {
    proto.getBoundingClientRect = emptyRect;
  }
}

installRangeLayoutStub();
