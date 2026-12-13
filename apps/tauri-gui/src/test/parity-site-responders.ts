/** Website showcase (`fixture=site`): its own chats, projects and code tree over the parity defaults. */

import {
  SITE_CODE_TREE,
  siteChatCatalog,
  siteChatProjects,
  siteCodeCatalog,
  siteLang,
  siteScene
} from "./fixtures/site-showcase.js";
import type { ParityScripted } from "./parity-session-responders.js";

export function registerSiteResponders(scripted: ParityScripted, params: URLSearchParams): void {
  const code = siteScene(params) === "code";
  const lang = siteLang(params);
  scripted.respondOk("listSessions", () => ({
    sessions: code ? siteCodeCatalog(lang) : siteChatCatalog(lang)
  }));
  scripted.respondOk("listProjects", () => ({ projects: siteChatProjects(lang) }));
  scripted.respondOk("listWorkspaceFiles", (request) => {
    const { path = "", depth = 4 } = (request ?? {}) as { path?: string; depth?: number };
    const prefix = path.length > 0 ? `${path}/` : "";
    const entries = SITE_CODE_TREE.filter((entry) => {
      const clean = entry.replace(/\/$/, "");
      if (!clean.startsWith(prefix) || clean === path) return false;
      const rest = clean.slice(prefix.length);
      return (
        rest.split("/").length <= depth && !rest.split("/").some((part) => part.startsWith("."))
      );
    }).map((entry) => {
      const clean = entry.replace(/\/$/, "");
      return {
        path: clean,
        name: clean.split("/").pop() ?? clean,
        isDirectory: entry.endsWith("/")
      };
    });
    return { success: true, entries, truncated: false };
  });
}
