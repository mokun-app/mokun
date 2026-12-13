/**
 * Pictures become inline data URLs (so a board file stays self-contained and
 * nothing is fetched): downscaled to 1600 px on the long side, re-encoded as
 * JPEG unless the picture needs transparency.
 */

const MAX_SIDE = 1600; // @provenance design
// Stays under `WHITEBOARD_LIMITS.imageSrcChars` (3_000_000), which spec validation enforces.
// @provenance contract
const MAX_SRC_CHARS = 2_900_000;
// Longest side an inserted picture is shown at on the board.
// @provenance design
const DISPLAY_MAX = 480;

export interface LoadedImage {
  src: string;
  /** Initial on-board size (board px). */
  width: number;
  height: number;
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("File read failed"));
    reader.readAsDataURL(file);
  });
}

function decode(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image decode failed"));
    image.src = src;
  });
}

export async function loadImageFile(file: File): Promise<LoadedImage | null> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return null;
  try {
    const original = await readAsDataUrl(file);
    const image = await decode(original);
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    let src = original;
    if (scale < 1 || original.length > MAX_SRC_CHARS || file.type === "image/gif") {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      src =
        file.type === "image/png"
          ? canvas.toDataURL("image/png")
          : canvas.toDataURL("image/jpeg", 0.85);
      if (src.length > MAX_SRC_CHARS) src = canvas.toDataURL("image/jpeg", 0.75);
    }
    if (src.length > MAX_SRC_CHARS) return null;
    const display = Math.min(1, DISPLAY_MAX / Math.max(image.naturalWidth, image.naturalHeight));
    return {
      src,
      width: Math.round(image.naturalWidth * display),
      height: Math.round(image.naturalHeight * display)
    };
  } catch {
    return null;
  }
}
