/** The screen of an empty chat: wordmark, greeting, the prompt in the middle and where to go next. */

import { readFileSync } from "node:fs";

import { visibleWidth, type Component, type ImageProtocol } from "@earendil-works/pi-tui";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";

import { ownEditor } from "../external-editor.js";
import { INSET } from "./grid.js";
import { center, fit, sliceEnd, spreadKeepingRight, wrap } from "./lines.js";
import { terminalPicture } from "./picture.js";
import { paint } from "./theme.js";
import { WORDMARK, WORDMARK_PX } from "./wordmark.generated.js";

/** Width of the prompt on the start screen. @provenance design */
export const HOME_WIDTH = 76;
/** Rows of the prompt, the hints and the footer, with and without the tip. @provenance design */
const BELOW_HEAD = { roomy: 13, tight: 9 };
/** Rows from which the screen has room for the tip and wider gaps. @provenance design */
const ROOMY_ROWS = 30;
/** Rows from which the wordmark leaves the prompt its room. @provenance design */
const WORDMARK_MIN_ROWS = 24;
/** Width of the wordmark as a picture, in columns. @provenance design */
const PICTURE_CELLS = 46;

const loadAsset = (): Buffer => readFileSync(new URL(`../assets/wordmark.png`, import.meta.url));

/** The wordmark as a picture where the terminal shows one, else in braille dots. */
class Wordmark {
  private picture: (() => readonly string[]) | undefined;

  constructor(private readonly source: HomeSource) {}

  private drawn(): readonly string[] {
    this.picture ??= terminalPicture(this.source.pictures(), (this.source.load ?? loadAsset)(), {
      ...WORDMARK_PX,
      cells: PICTURE_CELLS
    });
    return this.picture();
  }

  render(width: number): string[] {
    const dots = Math.max(...WORDMARK.map((line) => line.length));
    if (this.source.rows() < WORDMARK_MIN_ROWS || width <= Math.max(dots, PICTURE_CELLS)) {
      return [center(paint.accentBold("mokun"), width)];
    }
    // A panel cannot be drawn over a picture, only over text.
    if (this.source.pictures() && !this.source.covered()) {
      const indent = " ".repeat(Math.floor((width - PICTURE_CELLS) / 2));
      return this.drawn().map((row) => indent + row);
    }
    return WORDMARK.map((line) => center(paint.brand(line.padEnd(dots)), width));
  }
}

export interface HomeSource {
  view(): ChatStoreView;
  rows(): number;
  greeting(): string;
  folder(): string;
  version: string;
  /** Servers not connected for a reason; null while the runtime has not said. */
  mcpFailing(): number | null;
  notice(): string | null;
  /** How the terminal shows pictures; null when it cannot. */
  pictures(): ImageProtocol;
  /** Whether a panel lies over this screen. */
  covered(): boolean;
  /** The picture that goes with the message, starting at that column; no rows without one. */
  preview(width: number, indent: number): string[];
  load?(): Buffer;
}

export class HomeHead implements Component {
  private readonly wordmark: Wordmark;

  constructor(private readonly source: HomeSource) {
    this.wordmark = new Wordmark(source);
  }

  invalidate(): void {}

  render(width: number): string[] {
    const roomy = this.source.rows() >= ROOMY_ROWS;
    const gap = roomy ? ["", ""] : [""];
    const greeting = center(paint.bold(this.source.greeting()), width);
    const indent = Math.max(0, Math.floor((width - HOME_WIDTH) / 2)) + INSET;
    const preview = this.source.preview(width, indent);
    // The picture takes the wordmark's room, so that the prompt stays about where it was.
    const rows = preview.length
      ? [greeting, ...gap, ...preview]
      : [...this.wordmark.render(width), ...gap, greeting, ...gap];
    // pi-tui hands uneven shares to equal spacers, so the head brings the space above itself.
    const above = Math.max(
      0,
      Math.floor((this.source.rows() - rows.length - BELOW_HEAD[roomy ? "roomy" : "tight"]) / 2)
    );
    return [...Array<string>(above).fill(""), ...rows];
  }
}

/** The keys worth knowing first, right under the prompt. */
const NEXT: ReadonlyArray<readonly [string, string]> = [
  ["ctrl+s", "chats"],
  ["ctrl+t", "settings"],
  ["shift+tab", "mode"],
  ["ctrl+p", "commands"]
];

const TIPS = [
  "Type @ to add a file to your message",
  "Start a line with ! to run a command yourself",
  "Press ctrl+v to add the picture in your clipboard",
  "Run mokun -c to open a project's last chat",
  "/diff shows what changed, /rewind takes it back"
];

function pickTip(): string {
  const editor = ownEditor();
  const tips = editor ? [...TIPS, `Press ctrl+g to write a long message in ${editor}`] : TIPS;
  return tips[Math.floor(Math.random() * tips.length)]!;
}

export class HomeHints implements Component {
  private readonly tip = pickTip();

  constructor(private readonly source: Pick<HomeSource, "rows">) {}

  invalidate(): void {}

  render(width: number): string[] {
    const keys = NEXT.map(([key, what]) => `${key} ${paint.muted(what)}`);
    while (keys.length > 1 && fit(keys.join("  "), width) !== keys.join("  ")) keys.pop();
    const rows = ["", center(keys.join("    "), width)];
    if (this.source.rows() < ROOMY_ROWS) return rows;
    const tip = `${paint.brand("●")} ${paint.bold("Tip")}  ${paint.muted(this.tip)}`;
    return [...rows, "", "", center(tip, width)];
  }
}

/** Only a failure the runtime reports looks like one; a server that is still coming does not. */
function serverState(connected: number, total: number, failing: number | null): string {
  const count = `${connected}/${total} MCP`;
  if (connected >= total) return `${paint.success("●")} ${count}`;
  if (failing === null) return paint.muted(`○ ${count} connecting`);
  return failing ? `${paint.warning("●")} ${count} · /mcp` : paint.muted(`○ ${count}`);
}

/** Folder, branch and servers on the left, the version on the right. */
export class HomeFooter implements Component {
  constructor(private readonly source: HomeSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const { gitStrip, mcpConnected, mcpTotal } = this.source.view().stream.scalars;
    const branch = (gitStrip as { branch?: unknown } | null | undefined)?.branch;
    const place = this.source.folder() + (typeof branch === "string" ? `:${branch}` : "");
    const servers =
      Number(mcpTotal) > 0
        ? `   ${serverState(Number(mcpConnected), Number(mcpTotal), this.source.mcpFailing())}`
        : "";
    const version = paint.muted(`${this.source.version}  `);
    // A deep folder gives way at its start, where it says least.
    const room = width - visibleWidth(servers) - visibleWidth(version) - 4;
    const shown = visibleWidth(place) > room ? `…${sliceEnd(place, room - 1)}` : place;
    const left = `  ${paint.muted(shown)}${servers}`;
    const notice = this.source.notice();
    const rows = [spreadKeepingRight(left, version, width)];
    if (this.source.rows() >= ROOMY_ROWS) rows.push("");
    return notice ? [...wrap(notice, width).map((row) => center(row, width)), "", ...rows] : rows;
  }
}
