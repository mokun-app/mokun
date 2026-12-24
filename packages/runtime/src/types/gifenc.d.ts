/**
 * Ambient types for `gifenc` (MIT, ships no types). Only the surface the
 * video export uses (`tools/artifact/artifact-video-encode.ts`); the package is CJS,
 * so the loader picks whichever of the namespace / `default` carries the API.
 *
 * Shapes verified against gifenc@1.0.3.
 */

declare module "gifenc" {
  export type GifPalette = number[][];

  export interface GifFrameOptions {
    palette?: GifPalette;
    /** Frame delay in milliseconds (written as centiseconds). */
    delay?: number;
    /** 0 = loop forever, -1 = play once. */
    repeat?: number;
    first?: boolean;
    transparent?: boolean;
    transparentIndex?: number;
    dispose?: number;
  }

  export interface GifStream {
    writeFrame(index: Uint8Array, width: number, height: number, options?: GifFrameOptions): void;
    finish(): void;
    bytes(): Uint8Array;
  }

  export interface GifencModule {
    GIFEncoder(options?: { auto?: boolean; initialCapacity?: number }): GifStream;
    quantize(
      rgba: Uint8Array | Uint8ClampedArray,
      maxColors: number,
      options?: { format?: "rgb565" | "rgb444" | "rgba4444" }
    ): GifPalette;
    applyPalette(
      rgba: Uint8Array | Uint8ClampedArray,
      palette: GifPalette,
      format?: "rgb565" | "rgb444" | "rgba4444"
    ): Uint8Array;
  }

  const gifenc: GifencModule;
  export default gifenc;
}
