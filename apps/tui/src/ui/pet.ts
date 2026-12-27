/**
 * The desk pet, on terminals that can show pictures. The mood comes from the runtime and the timing
 * from the desktop's behavior module; the pictures are the desktop's cup, rendered ahead of time.
 *
 * It takes rows of its own: text beside a terminal picture would erase or restart it whenever it
 * changed.
 */

import { readFileSync } from "node:fs";

import {
  calculateImageRows,
  encodeITerm2,
  getCellDimensions,
  Image,
  type Component,
  type ImageProtocol
} from "@earendil-works/pi-tui";

import {
  initialCompanionBehavior,
  nextCompanionChangeAt,
  observeCompanionMood,
  readCompanionMood,
  resolveCompanionPose,
  type CompanionPetPose
} from "../../../tauri-gui/src/domain/companion-pet-behavior.js";

import { apngFrames } from "./apng.js";

/** Width of the picture in cells. @provenance design */
const PET_CELLS = 8;
/** Terminal rows below which the chat needs the space more. @provenance design */
export const PET_MIN_ROWS = 24;
/** Size of one rendered frame. @provenance contract */
const FRAME_PX = 192;

export interface PetSource {
  /** What the terminal showed pictures with before the full screen mode took over. */
  protocol: ImageProtocol;
  mood(): unknown;
  redraw(): void;
  load?(pose: CompanionPetPose): Buffer;
}

interface Animation {
  /** The rows of each picture. */
  pictures: Array<() => readonly string[]>;
  delayMs: number;
}

const theme = { fallbackColor: (text: string) => text };

/**
 * pi-tui turns iTerm2 pictures off in full screen, since it cannot delete or crop them. The pet's
 * rows hold nothing else and never scroll, so it writes the picture itself.
 */
function itermPicture(base64: string): string[] {
  const rows = calculateImageRows(
    { widthPx: FRAME_PX, heightPx: FRAME_PX },
    PET_CELLS,
    getCellDimensions()
  );
  const up = rows > 1 ? `\x1b[${rows - 1}A` : "";
  const picture = encodeITerm2(base64, { width: PET_CELLS, height: "auto" });
  return [...new Array<string>(rows - 1).fill(""), up + picture];
}

function loadAsset(pose: CompanionPetPose): Buffer {
  return readFileSync(new URL(`../assets/pet/${pose}.png`, import.meta.url));
}

export class Pet implements Component {
  private behavior = initialCompanionBehavior("idle", Date.now());
  private readonly animations = new Map<CompanionPetPose, Animation>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly source: PetSource) {}

  invalidate(): void {
    this.animations.clear();
  }

  stop(): void {
    clearTimeout(this.timer);
  }

  /** iTerm2 plays the whole file itself; the Kitty protocol gets one frame at a time. */
  private animation(pose: CompanionPetPose): Animation {
    const known = this.animations.get(pose);
    if (known) return known;
    const file = (this.source.load ?? loadAsset)(pose);
    const kitty = this.source.protocol === "kitty";
    const { frames, delayMs } = kitty ? apngFrames(file) : { frames: [file], delayMs: 0 };
    const pictures = frames.map((frame) => {
      const base64 = frame.toString("base64");
      if (!kitty) return () => itermPicture(base64);
      const image = new Image(base64, "image/png", theme, { maxWidthCells: PET_CELLS });
      return () => image.render(PET_CELLS + 2);
    });
    const animation = { pictures, delayMs };
    this.animations.set(pose, animation);
    return animation;
  }

  /** Wakes for the next frame, or for the next pose change when the terminal animates. */
  private schedule(delayMs: number, now: number): void {
    clearTimeout(this.timer);
    const change = nextCompanionChangeAt(this.behavior, now);
    const waits = [delayMs, change === null ? 0 : change - now].filter((wait) => wait > 0);
    if (waits.length === 0) return;
    this.timer = setTimeout(() => this.source.redraw(), Math.min(...waits));
    this.timer.unref();
  }

  render(width: number): string[] {
    const now = Date.now();
    this.behavior = observeCompanionMood(this.behavior, readCompanionMood(this.source.mood()), now);
    const { pictures, delayMs } = this.animation(resolveCompanionPose(this.behavior, now));
    this.schedule(pictures.length > 1 ? delayMs : 0, now);
    const picture = pictures[Math.floor(now / (delayMs || 1)) % pictures.length]!;
    const indent = Math.max(0, width - PET_CELLS - 1);
    const lines = picture();
    // The escape moves the cursor right without writing, so nothing is painted under the picture.
    return lines.map((line) => (line && indent ? `\x1b[${indent}C${line}` : line));
  }
}
