/**
 * The frames of a page that find in page searches, in reading order (a frame
 * before its children, siblings in document order), each with an isolated
 * world to run in. A frame in the page's process is reached through the page's
 * DevTools session; a frame in another process answers only on a session of
 * its own, opened here for the search and closed after it. Frames that are
 * hidden or take up no room are left out, as in the page-text read.
 */

import type { CDPSession, Frame, Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";
import { pageCdp } from "./browser-pane-page-cdp.js";
import { racePageRead } from "./browser-pane-page-state.js";
import { takesRoom } from "./browser-pane-page-text.js";

/**
 * Most frames searched per page; later ones are left out.
 * @provenance cap
 */
const FIND_FRAMES_MAX = 24;
const WORLD_NAME = "mokun-find-in-page";

export interface FindFrame {
  /** Runs `expression` in the frame's isolated world (it keeps its globals between calls). */
  evaluate<T>(expression: string): Promise<T>;
  /** Scrolls the frame into view in each ancestor document, innermost first. */
  reveal(): Promise<void>;
}

export interface FindFrames {
  frames: FindFrame[];
  /** Closes the sessions opened for this search. */
  close: () => void;
}

interface TreeNode {
  frame: { id: string };
  childFrames?: TreeNode[];
}

async function frameTree(cdp: CDPSession): Promise<TreeNode> {
  return ((await cdp.send("Page.getFrameTree")) as { frameTree: TreeNode }).frameTree;
}

/** A frame as Playwright knows it, with the session and DevTools frame id to run in. */
interface Located {
  frame: Frame;
  cdp: CDPSession;
  id: string;
}

function bind(located: Located): FindFrame {
  return {
    async evaluate<T>(expression: string): Promise<T> {
      const run = async (): Promise<{ value: T }> => {
        const { executionContextId } = await located.cdp.send("Page.createIsolatedWorld", {
          frameId: located.id,
          worldName: WORLD_NAME
        });
        const answer = await located.cdp.send("Runtime.evaluate", {
          expression,
          contextId: executionContextId,
          returnByValue: true
        });
        if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.text);
        return { value: answer.result.value as T };
      };
      const answer = await racePageRead(run(), paneDeadlineMs("read"));
      if (answer === undefined) throw new Error("the frame did not answer");
      return answer.value;
    },
    async reveal(): Promise<void> {
      for (let at: Frame | null = located.frame; at?.parentFrame(); at = at.parentFrame()) {
        await (await at.frameElement()).scrollIntoViewIfNeeded();
      }
    }
  };
}

/** Opens the page's searchable frames; the first is the main frame. */
export async function openFindFrames(page: Page): Promise<FindFrames> {
  const opened: CDPSession[] = [];
  const close = (): void => {
    for (const cdp of opened) {
      void cdp.detach().catch((error: unknown) => {
        noteSuppressedError("browser-pane-find-frames.close", error, "probe");
      });
    }
  };
  const located: Located[] = [];

  /** A frame in another process has a session of its own; a frame of the parent's process has none. */
  const ownSession = async (frame: Frame): Promise<{ cdp: CDPSession; root: TreeNode } | null> => {
    const cdp = await page
      .context()
      .newCDPSession(frame)
      .catch((error: unknown) => {
        noteSuppressedError("browser-pane-find-frames.session", error, "probe");
        return null;
      });
    if (!cdp) return null;
    opened.push(cdp);
    return { cdp, root: await frameTree(cdp) };
  };

  const visit = async (frame: Frame, cdp: CDPSession, node: TreeNode): Promise<void> => {
    located.push({ frame, cdp, id: node.frame.id });
    // The tree of a session lists only the frames of its process, in document order.
    const siblings = [...(node.childFrames ?? [])];
    for (const child of frame.childFrames()) {
      if (located.length >= FIND_FRAMES_MAX) return;
      const own = await ownSession(child);
      const inProcess = own ? undefined : siblings.shift();
      if (!own && !inProcess) continue;
      if (!(await takesRoom(child))) continue;
      await visit(child, own?.cdp ?? cdp, own?.root ?? inProcess!);
    }
  };

  try {
    const main = await pageCdp(page);
    await visit(page.mainFrame(), main, await frameTree(main));
    return { frames: located.map(bind), close };
  } catch (error) {
    close();
    throw error;
  }
}
