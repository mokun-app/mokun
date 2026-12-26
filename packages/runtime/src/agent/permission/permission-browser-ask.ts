/**
 * The browser half of the permission ask: which pages are this conversation's
 * own (no dialog) and which "always allow" rule a browser ask offers.
 */

import path from "node:path";
import { extractPermissionFacts } from "../../permissions/permission-facts.js";
import { evaluatePermissionRules } from "../../permissions/permission-rules.js";
import { parsePermissionRule, ruleHostOf } from "../../permissions/permission-rule-parse.js";
import { isDevServerUrl } from "../../tools/browser-pane/browser-pane-dev-origins.js";
import {
  isFileUrlInsideDir,
  localFilePathOf
} from "../../tools/browser-pane/browser-pane-local-files.js";
import {
  everySubjectUrl,
  isChromeEngineCall,
  resolveBrowserPermissionSubject,
  runsScriptOrSendsFiles
} from "../../tools/browser-pane/browser-pane-permission.js";
import { isLocalDevHost } from "../../tools/browser-pane/browser-pane-url.js";
import type { BrowserApprovalPage } from "../presentation/formatters/tool-labels-browser-approval.js";
import type {
  PermissionAskHostContext,
  PermissionAskPreflightInput,
  PermissionRememberRule
} from "./permission-ask-policy.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { coerceJsonObject } from "../../utils/tool-arg-utils.js";

/**
 * "Always allow on this host" for a browser action on one http(s) host:
 * `browser(domain:host)` for navigation and clicks, and for content actions on
 * a local dev host (a plain rule covers those there); `browser(control:host)`
 * for typing, keys and scripts on any other host. A loopback service is named
 * with its port (`localhost:3000`): its name is shared by every local service.
 * A call that lands on several hosts offers nothing: one rule would not answer it.
 * In the user's own Chrome the rule is `browser(chrome-control:host)` / `chrome-domain:`, and
 * every action on a page's content takes the control one.
 */
export function browserHostRememberRule(
  args: Record<string, unknown>,
  browserPage: BrowserApprovalPage | undefined,
  workspaceRoot?: string
): PermissionRememberRule | undefined {
  const subject = resolveBrowserPermissionSubject(args, browserPage?.url, workspaceRoot);
  const folder = fileFolderRememberRule(subject.urls, workspaceRoot);
  if (folder) return folder;
  const hosts = new Set<string>();
  let hostname = "";
  for (const raw of subject.urls) {
    if (!URL.canParse(raw)) return undefined;
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    hostname = url.hostname.toLowerCase();
    hosts.add(ruleHostOf(url));
  }
  const [host] = hosts;
  if (hosts.size !== 1 || !host) return undefined;
  // A local dev host is the user's own machine for the pane only; their Chrome has no such shortcut.
  const chrome = isChromeEngineCall(args);
  const scope = subject.textEntry && (chrome || !isLocalDevHost(hostname)) ? "control" : "domain";
  return { rule: `browser(${chrome ? "chrome-" : ""}${scope}:${host})`, label: host };
}

/**
 * What a plain "Allow" opens for the rest of the chat: full use of every web host the call lands
 * on, written as the rules "always" writes. Empty for a call that is asked each time.
 */
export function browserChatSiteRules(
  args: Record<string, unknown>,
  browserPage: BrowserApprovalPage | undefined,
  workspaceRoot?: string
): { rules: string[]; hosts: string[] } {
  const none = { rules: [], hosts: [] };
  if (runsScriptOrSendsFiles(args)) return none;
  const subject = resolveBrowserPermissionSubject(args, browserPage?.url, workspaceRoot);
  const hosts = new Set<string>();
  for (const raw of subject.urls) {
    const url = URL.canParse(raw) ? new URL(raw) : undefined;
    if (url?.protocol !== "http:" && url?.protocol !== "https:") return none;
    // `example.com` and `www.example.com` redirect into each other: one site.
    hosts.add(ruleHostOf(url).replace(/^www\.(?=[^.]+\.)/, ""));
  }
  const scope = isChromeEngineCall(args) ? "chrome-control" : "control";
  return { rules: [...hosts].map((host) => `browser(${scope}:${host})`), hosts: [...hosts] };
}

/** Whether the sites allowed for this chat cover the call: every page it lands on, same engine. */
export function isAllowedSiteCall(
  input: PermissionAskPreflightInput,
  parsedArgs: Record<string, unknown>
): boolean {
  const granted = input.sessionBrowserSites ?? [];
  if (input.toolName !== "browser" || granted.length === 0) return false;
  if (runsScriptOrSendsFiles(parsedArgs)) return false;
  const pageUrl = input.browserPage?.url;
  const facts = extractPermissionFacts("browser", parsedArgs, [], {
    ...(pageUrl ? { browserPageUrl: pageUrl } : {})
  });
  const rules = granted.flatMap((rule) => parsePermissionRule(rule, "allow", "session") ?? []);
  return evaluatePermissionRules(rules, facts, input.workspaceRoot)?.decision === "allow";
}

/**
 * "Always allow in this folder" for local pages: `browser(file:/folder)` when
 * every page the call lands on is a file in one folder. The label names the
 * folder (relative to the workspace when it lies inside).
 */
function fileFolderRememberRule(
  urls: readonly string[],
  workspaceRoot: string | undefined
): PermissionRememberRule | undefined {
  const folders = new Set<string>();
  for (const url of urls) {
    const filePath = /^file:/i.test(url) ? localFilePathOf(url) : null;
    if (filePath === null) return undefined;
    folders.add(path.dirname(filePath));
  }
  const [folder] = folders;
  if (folders.size !== 1 || !folder) return undefined;
  const rule = `browser(file:${folder})`;
  if (parsePermissionRule(rule, "allow", "session")?.pattern?.kind !== "file") return undefined;
  const inside = workspaceRoot !== undefined && isFileUrlInsideDir(urls[0]!, workspaceRoot);
  const relative = inside ? path.relative(workspaceRoot, folder) : "";
  return { rule, label: relative || folder };
}

/**
 * A browser action on this conversation's own page: one served by its own dev
 * servers, or a file inside its workspace root. Every page the call lands on
 * must be one.
 */
export function isOwnPageBrowserCall(
  input: PermissionAskPreflightInput,
  parsedArgs: Record<string, unknown>
): boolean {
  // The user's own Chrome has no own pages: nothing it shows is the conversation's dev server or workspace.
  if (input.toolName !== "browser" || isChromeEngineCall(parsedArgs)) return false;
  const subject = resolveBrowserPermissionSubject(
    parsedArgs,
    input.browserPage?.url,
    input.workspaceRoot
  );
  return everySubjectUrl(
    subject,
    (url) =>
      isDevServerUrl(url, input.devServerOrigins ?? []) ||
      (input.workspaceRoot !== "" && isFileUrlInsideDir(url, input.workspaceRoot))
  );
}

/**
 * The host context one call is judged on: a `browser` call in the user's own Chrome
 * sees that browser's page, never the pane's (a pane page such as a local dev server
 * must not stand for what the call will act on).
 */
export function hostContextForCall(
  context: PermissionAskHostContext | undefined,
  call: ProviderToolCall
): PermissionAskHostContext | undefined {
  if (!context || call.function.name !== "browser") return context;
  const args = coerceJsonObject(call.function.arguments);
  if (!args || !isChromeEngineCall(args)) return context;
  const { browserPage: _pane, chromeBrowserPage, ...rest } = context;
  return { ...rest, ...(chromeBrowserPage ? { browserPage: chromeBrowserPage } : {}) };
}
