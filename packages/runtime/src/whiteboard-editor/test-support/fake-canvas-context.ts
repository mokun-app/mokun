import type { TextStyle } from "../raster-text.js";

export interface Op {
  op: string;
  args: unknown[];
  font: string;
  fillStyle: string;
  strokeStyle: string;
  shadowBlur: number;
  shadowColor: string;
  letterSpacing: string;
}

/** Records every draw call with the state it ran under; text is chars × size × 0.5 wide (bold × 1.2). */
export class FakeContext {
  font = "400 10px sans-serif";
  fillStyle = "#000";
  strokeStyle = "#000";
  shadowBlur = 0;
  shadowColor = "transparent";
  shadowOffsetY = 0;
  letterSpacing = "0px";
  lineWidth = 1;
  lineCap = "butt";
  lineJoin = "miter";
  textAlign = "start";
  textBaseline = "alphabetic";
  globalAlpha = 1;
  ops: Op[] = [];
  private stack: Array<Record<string, unknown>> = [];

  measureText(text: string): { width: number } {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 10);
    return { width: text.length * size * 0.5 * (/\b700\b/.test(this.font) ? 1.2 : 1) };
  }
  private record(op: string, args: unknown[]): void {
    const { font, fillStyle, strokeStyle, shadowBlur, shadowColor, letterSpacing } = this;
    this.ops.push({
      op,
      args,
      font,
      fillStyle,
      strokeStyle,
      shadowBlur,
      shadowColor,
      letterSpacing
    });
  }
  save(): void {
    const {
      font,
      fillStyle,
      strokeStyle,
      shadowBlur,
      shadowColor,
      shadowOffsetY,
      letterSpacing,
      textAlign,
      textBaseline
    } = this;
    this.stack.push({
      font,
      fillStyle,
      strokeStyle,
      shadowBlur,
      shadowColor,
      shadowOffsetY,
      letterSpacing,
      textAlign,
      textBaseline
    });
  }
  restore(): void {
    Object.assign(this, this.stack.pop() ?? {});
  }
  fillText(...args: unknown[]): void {
    this.record("fillText", args);
  }
  strokeText(...args: unknown[]): void {
    this.record("strokeText", args);
  }
  fillRect(...args: unknown[]): void {
    this.record("fillRect", args);
  }
  fill(...args: unknown[]): void {
    this.record("fill", args);
  }
  stroke(...args: unknown[]): void {
    this.record("stroke", args);
  }
  beginPath(): void {}
  closePath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  arcTo(): void {}
  arc(): void {}
  rect(): void {}
  clip(): void {}
  scale(): void {}
  translate(): void {}
  rotate(): void {}
  setLineDash(): void {}
  drawImage(...args: unknown[]): void {
    this.record("drawImage", args);
  }
}

export const g = () => new FakeContext() as unknown as CanvasRenderingContext2D & FakeContext;
export const base: TextStyle = {
  size: 10,
  color: "#123456",
  family: "Test",
  lineHeight: 1.5,
  align: "left"
};
