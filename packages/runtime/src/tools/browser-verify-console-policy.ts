/**
 * Classify headless-browser console / page errors so environment noise
 * (pointer lock, fullscreen, autoplay) does not bury real runtime bugs
 * or fail verify for the whole interactive-web class.
 */

/**
 * CDP `Log.entry` sources the browser itself raises (policy notices, deprecations,
 * interventions); a page's own code reports as `javascript` / `console-api`, and a
 * failed request as `network`.
 */
export const BROWSER_GENERATED_LOG_SOURCES: ReadonlySet<string> = new Set([
  "security",
  "violation",
  "intervention",
  "deprecation",
  "recommendation"
]);

export type BrowserConsoleClass = "fatal" | "environment";

/**
 * Headless Chromium denies user-gesture / secure-context APIs that real
 * browsers grant after a click. These are not application bugs.
 */
const ENVIRONMENT_CONSOLE_RES: RegExp[] = [
  /\bnot valid for pointer lock\b/i,
  /\brequestPointerLock\b/i,
  /\bpointer.?lock\b/i,
  /\bFullscreen request denied\b/i,
  /\brequestFullscreen\b/i,
  /\bPermissions policy.*fullscreen\b/i,
  /\bplay\(\).*interact|user.?gesture|NotAllowedError.*play\b/i,
  /\bAutoplay policy\b/i,
  /\bDocument is not focused\b/i
];

/**
 * A console.warn that is really a thrown exception. Pages often catch and
 * log these as warnings ("scene stopped TypeError: …"), which would leave
 * behavioral_complete true.
 */
const EXCEPTION_SHAPED_CONSOLE_RE =
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|AggregateError)\b|is not a function|Cannot read propert(?:y|ies) of (?:null|undefined)|is not defined/i;

export function isExceptionShapedConsoleText(message: string): boolean {
  return EXCEPTION_SHAPED_CONSOLE_RE.test(message);
}

export function classifyBrowserConsoleMessage(message: string): BrowserConsoleClass {
  const text = message.trim();
  if (!text) return "fatal";
  if (ENVIRONMENT_CONSOLE_RES.some((re) => re.test(text))) return "environment";
  return "fatal";
}

export function partitionBrowserConsoleMessages(
  messages: string[],
  options?: {
    /** Texts the browser raised itself (see BROWSER_GENERATED_LOG_SOURCES): reported, never a page error. */
    browserNotices?: ReadonlySet<string>;
  }
): {
  fatal: string[];
  environment: string[];
} {
  const fatal: string[] = [];
  const environment: string[] = [];
  for (const message of messages) {
    const isEnvironment =
      classifyBrowserConsoleMessage(message) === "environment" ||
      options?.browserNotices?.has(message) === true;
    if (isEnvironment) environment.push(message);
    else fatal.push(message);
  }
  return { fatal, environment };
}

/**
 * Partition fatal console errors into pre-interaction vs post-interaction.
 * Post-interaction fatals are an explicit fail criterion (errors that only
 * appear after clicks/keyboard are easy to miss if only load-time is checked).
 */
export function partitionInteractionConsoleErrors(options: {
  fatalErrors: string[];
  errorsBeforeInteraction: string[];
}): { preInteraction: string[]; postInteraction: string[] } {
  const before = new Set(options.errorsBeforeInteraction);
  const preInteraction: string[] = [];
  const postInteraction: string[] = [];
  for (const msg of options.fatalErrors) {
    if (before.has(msg)) preInteraction.push(msg);
    else postInteraction.push(msg);
  }
  return { preInteraction, postInteraction };
}
