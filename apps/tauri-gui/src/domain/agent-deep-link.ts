/**
 * `mokun://agent/run?name=…&project=…&text=…` — a link from outside the app
 * (the shell forwards the URL text, `src-tauri/src/deep_link.rs`). This reads
 * it into the run it asks for; whether to start it is the user's call
 * (`application/agent-link-consent.ts`) and the runtime's.
 */

import type { AgentView } from "./agents.js";
import { trimEnds } from "./char-trim.js";

/** The handle alphabet a link's `name` must match (`contracts/agent-deep-link.json`). */
const LINK_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export interface AgentRunLink {
  /** The agent's handle. */
  name: string;
  /** A chat project's id or name; absent = the served project. */
  project?: string;
  /** The extra input for the run's first message. */
  text?: string;
}

/**
 * Longest `text` a link may carry, in grapheme clusters: it is shown in the
 * confirmation and sent as a message, and a URL is not a place for a document.
 * Shared with the Mac (`contracts/agent-deep-link.json`).
 * @provenance cap
 */
export const LINK_TEXT_MAX = 4000;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first `max` extended grapheme clusters of `text` (Swift `String.prefix`). */
function graphemePrefix(text: string, max: number): string {
  let end = 0;
  let count = 0;
  for (const piece of graphemes.segment(text)) {
    if (count === max) break;
    end = piece.index + piece.segment.length;
    count += 1;
  }
  return text.slice(0, end);
}

/**
 * The run a `mokun://agent/run` URL asks for; null for anything else. The
 * query is plain percent-encoding, not a form: `+` stays a plus (Swift's
 * `URLComponents` reads it the same way), only `%20` is a space.
 */
export function parseAgentRunLink(raw: string): AgentRunLink | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "mokun:" || url.hostname.toLowerCase() !== "agent") return null;
  if (trimEnds(url.pathname, "/").toLowerCase() !== "run") return null;
  const query = new URLSearchParams(url.search.replace(/\+/g, "%2B"));
  const name = query.get("name")?.trim() ?? "";
  if (!LINK_NAME.test(name)) return null;
  const project = query.get("project")?.trim() ?? "";
  const text = graphemePrefix(query.get("text")?.trim() ?? "", LINK_TEXT_MAX);
  return {
    name,
    ...(project ? { project } : {}),
    ...(text ? { text } : {})
  };
}

/** A link cannot start an agent whose powers the user has not trusted (or that changed since): it sends them to the trust card. */
export function linkNeedsTrust(agent: Pick<AgentView, "trust">): boolean {
  return agent.trust === "untrusted" || agent.trust === "changed";
}

/** The id of the chat project a link names (by id, else by name without case); null when none matches. */
export function linkProjectId(
  project: string | undefined,
  projects: ReadonlyArray<{ id: string; name: string }>
): string | null {
  if (!project) return null;
  const byId = projects.find((entry) => entry.id === project);
  if (byId) return byId.id;
  const key = project.toLowerCase();
  return projects.find((entry) => entry.name.toLowerCase() === key)?.id ?? null;
}
