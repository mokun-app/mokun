import { describe, expect, it } from "vitest";

import {
  createFullScreenTracker,
  modelShellText,
  renderTerminal,
  openSequenceTailLength,
  readModelShellWindow,
  renderTerminalText,
  startsOnFullScreen
} from "./terminal-text.js";

describe("createFullScreenTracker", () => {
  it("follows switches, also one cut across two chunks", () => {
    const follow = createFullScreenTracker();
    expect(follow("~/app % top\r\n")).toBe(false);
    expect(follow("\u001b[?10")).toBe(false);
    expect(follow("49hcpu 12%")).toBe(true);
    expect(follow("cpu 13%\u001b")).toBe(true);
    expect(follow("[?1049l~/app % ")).toBe(false);
  });
});

describe("startsOnFullScreen", () => {
  it("reads the side from the tail's first switch, else from the state now", () => {
    expect(startsOnFullScreen("cpu 12%\u001b[?1049l~/app %", false)).toBe(true);
    expect(startsOnFullScreen("~/app % top\u001b[?1049hcpu", true)).toBe(false);
    expect(startsOnFullScreen("cpu 12%", true)).toBe(true);
    expect(startsOnFullScreen("~/app % ls", false)).toBe(false);
  });
});

describe("renderTerminalText (G26)", () => {
  it("strips colour, cursor and OSC title sequences", () => {
    expect(renderTerminalText("\u001b[32m✔ done\u001b[0m\r\n")).toBe("✔ done\n");
    expect(renderTerminalText("\u001b]0;npm install\u0007old\u001b[2K\u001b[1Gadded 3")).toBe(
      "added 3"
    );
  });

  it("keeps the last redraw of a carriage-return progress line", () => {
    expect(renderTerminalText("progress 10%\rprogress 50%\rprogress 100%\nok")).toBe(
      "progress 100%\nok"
    );
  });

  it("applies backspaces and drops a sequence cut at the slice end", () => {
    expect(renderTerminalText("yess\bterday")).toBe("yesterday");
    expect(renderTerminalText("tail\u001b[3")).toBe("tail");
  });

  it("only rewrites PTY output; pipe output is passed through", () => {
    const raw = "\u001b[31mred\u001b[0m";
    expect(modelShellText({ transport: "pty" }, raw)).toBe("red");
    expect(modelShellText({ transport: "pipe" }, raw)).toBe(raw);
  });
});

describe("escape sequences beyond CSI/OSC", () => {
  it("strips nF escapes with intermediates and private two-byte escapes", () => {
    expect(renderTerminalText("\u001b(Bplain\u001b[m")).toBe("plain");
    expect(renderTerminalText("\u001b=keypad\u001b>")).toBe("keypad");
    expect(renderTerminalText("\u001b7saved\u001b8")).toBe("saved");
    expect(renderTerminalText("\u001b)0line\u001bM")).toBe("line");
    expect(renderTerminalText("tail\u001b(")).toBe("tail");
  });
});

describe("model reads start on a sequence boundary", () => {
  it("reports how much of a crossing sequence precedes the boundary", () => {
    expect(openSequenceTailLength("text \u001b[3")).toBe(3);
    expect(openSequenceTailLength("\u001b[31mred")).toBe(0);
    expect(openSequenceTailLength("no escapes")).toBe(0);
  });

  it("never begins a PTY page with a stray sequence fragment", () => {
    const raw = "aaaa\u001b[31mRED\u001b[0m done";
    const task = { transport: "pty" as const, output: raw, outputTruncated: false };
    // Offset 7 sits inside `ESC[31m` (after "ESC[3").
    const read = readModelShellWindow(task, 7, 100);
    expect(read.text).toBe("RED done");
    expect(read.nextOffset).toBe(raw.length);
    expect(read.offset).toBe(4);
  });

  it("leaves pipe pages untouched", () => {
    const task = { transport: "pipe" as const, output: "abc[31mdef", outputTruncated: false };
    expect(readModelShellWindow(task, 3, 100).text).toBe("[31mdef");
  });
});

describe("a live shell's screen", () => {
  it("replays a prompt redraw instead of doubling it", () => {
    // zsh: typed echo, then the line is erased and drawn again after Enter.
    const raw = "~/app % ls\r\u001b[K~/app % ls\r\nREADME.md\r\n~/app % ";
    expect(renderTerminalText(raw)).toBe("~/app % ls\nREADME.md\n~/app %");
  });

  it("applies erase-to-end, erase-line and cursor moves along the line", () => {
    expect(renderTerminalText("abcdef\u001b[3D\u001b[K")).toBe("abc");
    expect(renderTerminalText("abcdef\r\u001b[2Kxy")).toBe("xy");
    expect(renderTerminalText("abcdef\r\u001b[3C\u001b[1P")).toBe("abcef");
    expect(renderTerminalText("ab\u001b[3Cz")).toBe("ab   z");
    // zsh's end-of-line marker is blanked by a carriage return and a space.
    expect(renderTerminalText("%    \r \r~/app % ")).toBe("~/app %");
  });

  it("drops what a full-screen program drew and says one is still open", () => {
    const shell = "~/app % vim notes.md\r\n";
    const screen = '\u001b[?1049h\u001b[H\u001b[2Jline one\r\n~\r\n~ "notes.md" 1L\u001b[?25l';
    const open = renderTerminal(`${shell}${screen}`);
    expect(open).toEqual({ text: "~/app % vim notes.md\n", fullScreenOpen: true });

    const closed = renderTerminal(`${shell}${screen}\u001b[?1049l~/app % `);
    expect(closed.fullScreenOpen).toBe(false);
    expect(closed.text).toBe("~/app % vim notes.md\n~/app %");
    expect(renderTerminal("a\u001b[?47hdraw\u001b[?47lb").text).toBe("ab");
    expect(renderTerminal("a\u001b[?1047hdraw\u001b[?1047lb").text).toBe("ab");
  });

  it("keeps text after a stray escape and drops only a cut-off sequence", () => {
    expect(renderTerminalText("a\u001bé b")).toBe("aé b");
    expect(renderTerminalText("cut\u001b[?10")).toBe("cut");
  });
});
