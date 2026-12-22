/**
 * What the diagnostics bundle may say, for a bundle that ends up in a public
 * issue. The bundle is an allowlist: a log line keeps its stamp, module tag,
 * a fixed vocabulary of lifecycle words, error codes and class names, and
 * `key=value` fields whose value is a number, a flag or a short identifier;
 * settings keep numbers, flags and identifier-shaped choices. Everything else
 * is dropped, not cleaned, because free text (prompts, paths, titles, URLs,
 * quoted errors) cannot be recognised by pattern. `redactDiagnosticText` stays
 * behind it as a last net: secret shapes belong to `ReplayRedactor`, plus
 * credential headers, e-mail addresses and account names in home-folder paths.
 */
import { ReplayRedactor } from "../replay/redaction.js";
import { escapeRegExp } from "../utils/literal-string.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { TimelineGroup } from "./log-timeline.js";
import { trimTrailing } from "../utils/char-trim.js";

const CREDENTIAL_HEADER =
  /\b((?:proxy-)?authorization|(?:set-)?cookie|x-api-key)(["']?\s*[:=]\s*["']?)(?!<SECRET_)[^\r\n"]+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const POSIX_ACCOUNT_HOME = /(?<![A-Za-z0-9_.-])\/(Users|home)\/(?!<user>)[^/\s"'\\:]+/g;
const WINDOWS_ACCOUNT_HOME = /\b([A-Za-z]:[\\/]+Users[\\/]+)(?!<user>)[^\\/\s"']+/g;

export interface DiagnosticRedactionOptions {
  homeDir: string;
  /** Share one across a bundle so equal secrets keep equal `<SECRET_n>` handles. */
  redactor?: ReplayRedactor;
}

/** The home folder as it appears raw and JSON-escaped, longest spelling first. */
function homeDirSpellings(homeDir: string): string[] {
  const trimmed = trimTrailing(homeDir, "\\/");
  if (trimmed === "") return [];
  return [...new Set([trimmed.replace(/\\/g, "\\\\"), trimmed])];
}

function redactHomeDir(text: string, homeDir: string): string {
  let output = text;
  for (const spelling of homeDirSpellings(homeDir)) {
    output = output.replace(
      new RegExp(`${escapeRegExp(spelling)}(?=$|[/\\\\\\s"'):,;\\]}])`, "g"),
      "~"
    );
  }
  return output.replace(POSIX_ACCOUNT_HOME, "/$1/<user>").replace(WINDOWS_ACCOUNT_HOME, "$1<user>");
}

export function redactDiagnosticText(text: string, options: DiagnosticRedactionOptions): string {
  const redactor = options.redactor ?? new ReplayRedactor();
  const withoutSecrets = redactor.redact(text);
  const withoutHeaders = withoutSecrets.replace(
    CREDENTIAL_HEADER,
    (_match, name: string, separator: string) => `${name}${separator}<REDACTED>`
  );
  return redactHomeDir(withoutHeaders.replace(EMAIL, "<email>"), options.homeDir);
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
const FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
const SECRET_KEY = /(?:api)?key|secret|password|credential|passphrase/i;
const NUMBER = /^-?\d{1,15}(?:\.\d{1,6})?$/;
const SHORT_WORD = /^[A-Za-z][A-Za-z0-9_.:-]{0,39}$/;
/** A model id: one optional `vendor/` segment, no path, no `@`. */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}(?:\/[A-Za-z0-9_.:-]{1,80})?$/;
const ERROR_CODE = /^(?:E[A-Z0-9]{3,}|ERR_[A-Z0-9_]+|[A-Z][A-Za-z]{2,}Error)$/;
const STAMPED_TEXT = /^(\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})) pid=(\d+) (\S+)(?: (.*))?$/;
const LEADING_TAG = /^\[([^\]\s]+)\] ?/;
const FIELD = /(?<!\S)([A-Za-z_][A-Za-z0-9_]*)=("(?:[^"\\]|\\.)*"|\S+)/g;
const ROLE = /^[a-z][a-z-]{0,30}(?::(?:chat|code|companion))?$/;

/** Field keys whose short-identifier value is a choice made by the code, not text. */
const CHOICE_KEYS = new Set([
  "reason",
  "kind",
  "phase",
  "mode",
  "host",
  "state",
  "source",
  "provider",
  "engine",
  "type",
  "stage",
  "tier",
  "transport",
  "format",
  "platform",
  "level",
  "role",
  "code",
  "status"
]);
const MODEL_KEYS = new Set(["model", "defaultModel"]);

/**
 * Words a log line may keep. Common lifecycle and technical vocabulary: on
 * its own it says nothing about what a chat or a project was about.
 */
const LOG_VOCABULARY = new Set(
  (
    "a an and or but not no yes the of in on off at by for from to with without is are was were be been " +
    "it its this that after before until while when then again still already now once more max min " +
    "start started starting stop stopped stopping done ready listening boot booted begin end first last next " +
    "failed fail failure error errors warn warning timeout timed out retry retrying retried attempt attempts " +
    "fallback skipped skip ignoring ignored index indexing reconcile backfill vector worker workers host " +
    "crash crashes crashed exit exited killed spawn spawned connect connected connecting disconnected " +
    "close closed open opened load loaded loading init initialized initializing memory memories snapshot " +
    "server request response protocol version negotiated supported stdio loopback missing invalid exceeds " +
    "cap limit full changed field fields state session sessions wire model provider token tokens cache " +
    "hit miss prefix slot gui runtime run running queue queued drain flush write read file files db " +
    "database lock locked busy rotate rotated update updated check checking download downloading install " +
    "installed abort aborted cancel cancelled canceled complete completed finished total count size bytes " +
    "duration latency status code reason mode set unset found hash space era best-effort ipc broadcast " +
    "unpatchable largest opts type user ms port ok true false null undefined idle active stale fresh " +
    "resume resumed pause paused wake wakeup sleep slow fast pending process child stream streaming turn " +
    "turns chat tool tools mcp lsp sandbox browser companion embedding embeddings rerank scan scans " +
    "watch watcher event events handler handlers task tasks job jobs step steps migrate migration " +
    "migrated recovered recover recovery repair repaired reset restart restarted restarting enabled " +
    "disabled available unavailable unsupported denied allowed granted refused rejected accepted"
  ).split(/\s+/)
);

function isPlainChoice(value: string): boolean {
  return SHORT_WORD.test(value);
}

/** One `key=value` field of a log line: numbers and flags as they are, choices if short, else omitted. */
function projectField(key: string, rawValue: string): string | null {
  if (!FIELD_KEY.test(key) || SECRET_KEY.test(key)) return null;
  const value = rawValue.startsWith('"') ? "" : trimTrailing(rawValue, ",;.");
  if (NUMBER.test(value) || value === "true" || value === "false") return `${key}=${value}`;
  if (CHOICE_KEYS.has(key) && isPlainChoice(value)) return `${key}=${value}`;
  if (MODEL_KEYS.has(key) && MODEL_ID.test(value)) return `${key}=${value}`;
  return `${key}=<omitted>`;
}

/** The words of a message that belong to the log vocabulary; each run of anything else becomes `…`. */
function projectProse(prose: string): string {
  const kept: string[] = [];
  for (const token of prose.split(/\s+/).filter(Boolean)) {
    const word = token.replace(/^[("'[]+|[)"'\],.:;!?]+$/g, "");
    const keep =
      ERROR_CODE.test(word) ||
      NUMBER.test(word) ||
      (/^[A-Za-z][A-Za-z-]*$/.test(word) && LOG_VOCABULARY.has(word.toLowerCase()));
    const text = keep ? word : "…";
    if (text === "…" && kept.at(-1) === "…") continue;
    kept.push(text);
  }
  return kept.join(" ");
}

function projectMessage(message: string): string {
  const fields: string[] = [];
  const prose = message.replace(FIELD, (_match, key: string, value: string) => {
    const field = projectField(key, value);
    if (field) fields.push(field);
    return " ";
  });
  return [projectProse(prose), ...fields].filter(Boolean).join(" ");
}

function projectTag(tag: string | undefined): string {
  const base = tag?.split(":")[0] ?? "";
  return IDENTIFIER.test(base) ? `[${base}] ` : "";
}

interface ParsedLogLine {
  ts: string;
  pid: string;
  role: string;
  tag?: string;
  msg: string;
  fields: Array<[string, unknown]>;
}

function parseStampedLine(line: string): ParsedLogLine | null {
  const text = STAMPED_TEXT.exec(line);
  if (text) {
    const body = text[4] ?? "";
    const tagged = LEADING_TAG.exec(body);
    return {
      ts: text[1]!,
      pid: text[2]!,
      role: text[3]!,
      ...(tagged?.[1] ? { tag: tagged[1] } : {}),
      msg: tagged ? body.slice(tagged[0].length) : body,
      fields: []
    };
  }
  if (!line.startsWith("{")) return null;
  try {
    const record = JSON.parse(line) as Record<string, unknown>;
    const { ts, pid, role, tag, msg, ...rest } = record;
    if (typeof ts !== "string") return null;
    return {
      ts,
      pid: String(Number.isFinite(Number(pid)) ? Number(pid) : 0),
      role: typeof role === "string" ? role : "",
      ...(typeof tag === "string" ? { tag } : {}),
      msg: typeof msg === "string" ? msg : "",
      fields: Object.entries(rest)
    };
  } catch (error) {
    noteSuppressedError("diagnostic-redaction.parseStampedLine", error, "probe");
    return null;
  }
}

function jsonFieldText(value: unknown): string {
  return typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : `"${String(value)}"`;
}

/**
 * One timeline group as one allowlisted line. Continuation lines (child
 * output, stack traces, anything unstamped) are counted, never kept.
 */
export function projectLogGroup(group: TimelineGroup): string {
  const [first = "", ...continuation] = group.lines;
  const parsed = parseStampedLine(first);
  const dropped = continuation.length > 0 ? ` (+${continuation.length} lines omitted)` : "";
  if (!parsed) {
    return `${new Date(group.ts).toISOString()} unrecognised line omitted${dropped}`;
  }
  const fieldText = parsed.fields.map(([key, value]) => `${key}=${jsonFieldText(value)}`).join(" ");
  const message = projectMessage([parsed.msg, fieldText].filter(Boolean).join(" "));
  const role = ROLE.test(parsed.role) ? parsed.role : "unknown";
  const head = `${parsed.ts} pid=${parsed.pid} ${role}`;
  return `${head} ${projectTag(parsed.tag)}${message}${dropped}`.trimEnd();
}

export function renderPublicTimeline(groups: TimelineGroup[]): string {
  return groups.length > 0 ? `${groups.map(projectLogGroup).join("\n")}\n` : "";
}

const CHOICE_SETTINGS = new Set([
  "provider",
  "themeId",
  "chatStreamRevealMode",
  "notificationLevel",
  "cavemanLevel",
  "answerLength",
  "answerTone",
  "answerLanguage",
  "toonOutput",
  "toonDelimiter",
  "searchBackend",
  "webFetchEngine",
  "browserSearchEngine",
  "speechVoiceId"
]);
const MODEL_SETTINGS = new Set(["defaultModel"]);
const ENDPOINT_KEY = /(?:url|endpoint)$/i;

/** Where an endpoint points, without saying which: `loopback`, `private-network` or `remote`. */
export function classifyEndpoint(value: string): "loopback" | "private-network" | "remote" {
  let host = "";
  try {
    host = new URL(value.includes("://") ? value : `http://${value}`).hostname.toLowerCase();
  } catch (error) {
    noteSuppressedError("diagnostic-redaction.classifyEndpoint", error, "probe");
    return "remote";
  }
  if (host === "localhost" || host === "::1" || host === "[::1]" || /^127\./.test(host)) {
    return "loopback";
  }
  if (/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host)) {
    return "private-network";
  }
  return host.endsWith(".local") || host.endsWith(".lan") || !host.includes(".")
    ? "private-network"
    : "remote";
}

function choiceList(value: unknown, pattern: RegExp): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && pattern.test(entry))
    : [];
}

function projectEnabledModels(value: unknown): Array<{ provider: string; model: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const { provider, model } = (entry ?? {}) as Record<string, unknown>;
    return typeof provider === "string" &&
      typeof model === "string" &&
      isPlainChoice(provider.replace(/^custom:/, "c")) &&
      MODEL_ID.test(model)
      ? [{ provider, model }]
      : [];
  });
}

function projectCustomProviders(value: unknown): Array<{ id: string; endpoint: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const { id, baseUrl } = (entry ?? {}) as Record<string, unknown>;
    return typeof id === "string" && IDENTIFIER.test(id)
      ? [
          {
            id,
            endpoint: typeof baseUrl === "string" && baseUrl ? classifyEndpoint(baseUrl) : "unset"
          }
        ]
      : [];
  });
}

/**
 * The settings a bug report needs: numbers and flags, choices, the provider
 * and model ids, and where each endpoint points. Key values, URLs, names,
 * paths and personalization text never leave; their keys are only counted.
 */
export function projectSettingsForDiagnostics(settings: Record<string, unknown>): string {
  const out: Record<string, unknown> = {};
  let omitted = 0;
  for (const [key, value] of Object.entries(settings)) {
    if (!FIELD_KEY.test(key) || SECRET_KEY.test(key)) {
      omitted += 1;
    } else if (
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
    ) {
      out[key] = value;
    } else if (typeof value === "string" && ENDPOINT_KEY.test(key)) {
      if (value) out[`${key}Target`] = classifyEndpoint(value);
    } else if (typeof value === "string" && CHOICE_SETTINGS.has(key) && isPlainChoice(value)) {
      out[key] = value;
    } else if (typeof value === "string" && MODEL_SETTINGS.has(key) && MODEL_ID.test(value)) {
      out[key] = value;
    } else if (key === "enabledModels") {
      out[key] = projectEnabledModels(value);
    } else if (key === "customProviders") {
      out[key] = projectCustomProviders(value);
    } else if (key === "providerOrder") {
      out[key] = choiceList(value, /^[A-Za-z][A-Za-z0-9_.:-]{0,47}$/);
    } else {
      omitted += 1;
    }
  }
  return `${JSON.stringify({ ...out, omittedSettings: omitted }, null, 2)}\n`;
}
