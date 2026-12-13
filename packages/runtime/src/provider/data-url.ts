import { noteSuppressedError } from "../utils/unknown-error.js";

/** `data:<type>[;base64],<data>` as a media type and base64 payload; undefined for any other URL. */
export function parseDataUrl(url: string): { mediaType: string; base64: string } | undefined {
  const match = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(url);
  if (!match) return undefined;
  const [, mediaType = "", params = "", data = ""] = match;
  return {
    mediaType,
    base64: /;base64$/i.test(params) ? data : percentDecodedBase64(data)
  };
}

function percentDecodedBase64(data: string): string {
  try {
    return Buffer.from(decodeURIComponent(data)).toString("base64");
  } catch (error) {
    noteSuppressedError("data-url.percent-decode", error, "best-effort");
    return Buffer.from(data).toString("base64");
  }
}
