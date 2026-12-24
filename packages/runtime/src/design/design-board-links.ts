/**
 * Flows a website's pages already have: the `<a href>` links between the pages
 * of one design folder, read through `tools/page-references.ts` and laid on the
 * board as `derived` connectors (`WhiteboardConnector.derived`). The board
 * keeps them true to the links — a new link adds an arrow, a removed one takes
 * its arrow away, a changed link target moves it — and leaves alone any
 * connector that is not derived (the user's or the model's), so a drawn arrow
 * between two pages always wins over the links.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import type { ArtifactPreviewUnit } from "../chat/chat-artifact-previews.js";
import { WhiteboardEditSession } from "../whiteboard/whiteboard-edit.js";
import { elementOwners } from "../whiteboard/whiteboard-owners.js";
import { isLocalReference, pageLinks, type PageLink } from "../tools/page-references.js";
import { decodeUriComponentOrRaw } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Pages larger than this are not read for links.
 * @provenance cap
 */
const MAX_PAGE_BYTES = 1_000_000;

/** The ink of a derived flow: quieter than a drawn arrow, dashed besides. */
const DERIVED_INK = "#8a94a3";

/** One link between two pages of a folder; pages are `<sessionId>/<ref>`. */
export interface DerivedFlow {
  from: string;
  to: string;
  /** Selector of the link on the source page. */
  anchor: string;
}

/** The session ref an `href` on the page `fromRef` names, or undefined when it names no local file. */
function linkTarget(href: string, fromRef: string): string | undefined {
  if (!isLocalReference(href)) return undefined;
  const file = decodeUriComponentOrRaw(href.replace(/[?#].*$/, ""));
  if (!file) return undefined;
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromRef), file));
  return joined.endsWith("/") ? `${joined}index.html` : joined;
}

/** The flows of one folder: a page's first link to each other page of the folder. */
export function deriveFlows(
  units: readonly ArtifactPreviewUnit[],
  linksOf: (pageKey: string) => readonly PageLink[]
): DerivedFlow[] {
  const flows: DerivedFlow[] = [];
  for (const unit of units) {
    const keys = new Set(unit.pages.map((page) => `${unit.sessionId}/${page.ref}`));
    for (const page of unit.pages) {
      const from = `${unit.sessionId}/${page.ref}`;
      const reached = new Set<string>([from]);
      for (const link of linksOf(from)) {
        const target = linkTarget(link.href, page.ref);
        const to = target === undefined ? undefined : `${unit.sessionId}/${target}`;
        if (to === undefined || !keys.has(to) || reached.has(to)) continue;
        reached.add(to);
        flows.push({ from, to, anchor: link.selector });
      }
    }
  }
  return flows;
}

/** The flows between the pages of every folder of `units` that holds more than one page. */
export async function readDesignFlows(
  units: readonly ArtifactPreviewUnit[]
): Promise<DerivedFlow[]> {
  const several = units.filter((unit) => unit.pages.length > 1);
  const links = new Map<string, PageLink[]>();
  for (const unit of several) {
    for (const page of unit.pages) {
      if (page.size > MAX_PAGE_BYTES) continue;
      try {
        links.set(
          `${unit.sessionId}/${page.ref}`,
          pageLinks(await readFile(page.absolutePath, "utf8"))
        );
      } catch (error) {
        noteSuppressedError("design-board-links.read", error, "best-effort");
      }
    }
  }
  return deriveFlows(several, (key) => links.get(key) ?? []);
}

/** Page element ids by page (`<sessionId>/<ref>`); the first tile of a page speaks for it. */
function pageElementIds(session: WhiteboardEditSession): Map<string, string> {
  const ids = new Map<string, string>();
  for (const owner of elementOwners(session.spec)) {
    for (const element of owner.elements) {
      if (element.kind === "page" && !ids.has(element.page)) ids.set(element.page, element.id);
    }
  }
  return ids;
}

/** Bring the board's derived connectors in line with `flows`; every other connector stays as it is. */
export function applyDerivedFlows(
  session: WhiteboardEditSession,
  flows: readonly DerivedFlow[]
): void {
  const ids = pageElementIds(session);
  const wanted = new Map<string, DerivedFlow & { fromId: string; toId: string }>();
  for (const flow of flows) {
    const fromId = ids.get(flow.from);
    const toId = ids.get(flow.to);
    if (fromId && toId) wanted.set(`${fromId}→${toId}`, { ...flow, fromId, toId });
  }
  const held = new Set<string>();
  for (const connector of [...(session.spec.connectors ?? [])]) {
    const key = `${connector.from}→${connector.to}`;
    held.add(key);
    if (!connector.derived) continue;
    const flow = wanted.get(key);
    if (!flow) session.disconnect({ id: connector.id });
    else if (connector.anchor !== flow.anchor)
      session.connect({ id: connector.id, anchor: flow.anchor, derived: true });
  }
  for (const [key, flow] of wanted) {
    if (held.has(key)) continue;
    session.connect({
      from: flow.fromId,
      to: flow.toId,
      anchor: flow.anchor,
      derived: true,
      dash: true,
      color: DERIVED_INK
    });
  }
}
