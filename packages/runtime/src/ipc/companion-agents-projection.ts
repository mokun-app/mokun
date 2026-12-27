/**
 * What a phone reads of the agents methods: no folder, file or command of this
 * computer. Rows keep codes and the short sentences; grants keep kind labels.
 */
import { isRecord, asScalarString } from "../utils/unknown-record.js";
import { grantKindLabel, toolKindLabel } from "../agent/agent-runs/grant-summary.js";
import {
  ABSOLUTE_PATH_START,
  namesAbsolutePath,
  pathFreeReason,
  phoneKeepsSubject
} from "../agent/agent-runs/diagnostic-text.js";

export function mapList(
  result: Record<string, unknown>,
  key: string,
  map: (item: unknown) => unknown
): Record<string, unknown> {
  const list: unknown = result[key];
  return Array.isArray(list)
    ? { ...result, [key]: list.map((item: unknown) => map(item)) }
    : result;
}

/** Diagnostics in the phone's form: without the subjects that stay home, worded for the phone. */
function withoutDiagnosticPaths(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry): unknown => {
    if (!isRecord(entry) || phoneKeepsSubject(String(entry.code), asScalarString(entry.subject))) {
      return entry;
    }
    const { subject: _subject, text, ...rest } = entry;
    // The sentence may name the path or a step only this computer offers: the short form takes its place.
    const short = typeof rest.textShort === "string" ? { text: rest.textShort } : {};
    return { ...rest, ...(text === undefined ? {} : short), subject: "" };
  });
}

/**
 * A refused start: its problems in the phone's form, and the one-line `error` the
 * same short sentences, since the worded one names what the problems leave out.
 */
function withoutBlockedPaths(result: Record<string, unknown>): Record<string, unknown> {
  const blocked = result.blocked;
  if (!isRecord(blocked)) return result;
  const problems = withoutDiagnosticPaths(blocked.problems);
  const error = (Array.isArray(problems) ? problems : [])
    .flatMap((entry: unknown) =>
      isRecord(entry) && typeof entry.text === "string" ? [entry.text] : []
    )
    .join(" ");
  const { error: _full, ...rest } = result;
  return { ...rest, ...(error ? { error } : {}), blocked: { ...blocked, problems } };
}

/** An occurrence that did not run keeps its code and time; a folder or command subject stays home. */
function withoutDidNotRunPath(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return (withoutDiagnosticPaths([value]) as unknown[])[0];
}

/** A worded reason without its path; free text has no short form and is left out. */
function shortReason(value: Record<string, unknown>): Record<string, unknown> {
  const { reasonText: _text, reasonTextShort, ...rest } = value;
  return typeof reasonTextShort === "string"
    ? { ...rest, reasonText: reasonTextShort, reasonTextShort }
    : rest;
}

/** Waiting triggers keep their times; the reason (a `code:subject` list) is redacted like any other. */
function withoutPendingPaths(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry): unknown =>
    isRecord(entry) && typeof entry.reason === "string"
      ? {
          ...shortReason(entry),
          reason: redactReasonForCompanion(pathFreeReason(entry.reason))
        }
      : entry
  );
}

/** Agent-row facts that name a Mac path or command in their subject. */
function withoutRowPaths(entry: Record<string, unknown>): Record<string, unknown> {
  return {
    ...entry,
    ...("diagnostics" in entry ? { diagnostics: withoutDiagnosticPaths(entry.diagnostics) } : {}),
    ...("didNotRun" in entry ? { didNotRun: withoutDidNotRunPath(entry.didNotRun) } : {}),
    ...("pending" in entry ? { pending: withoutPendingPaths(entry.pending) } : {})
  };
}

/** A folder trigger keeps its one-line summary; the Mac path and pattern stay home. */
function withoutTriggerPaths(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((trigger): unknown => {
    if (!isRecord(trigger) || trigger.kind !== "folder") return trigger;
    const { path: _path, pattern: _pattern, ...rest } = trigger;
    return rest;
  });
}

/**
 * A reason a phone may read: no quoted or backticked span (where a command or
 * file name sits), and nothing from the first absolute location on: a folder
 * name may hold spaces, so where a path ends cannot be read from prose.
 */
const REASON_REDACTIONS: readonly RegExp[] = [
  /`[^`]*`/gu,
  /"[^"]*"/gu,
  /'[^']*[\\/][^']*'/gu,
  new RegExp(`${ABSOLUTE_PATH_START.source}.*`, "gsu")
];

export function redactReasonForCompanion(reason: string): string {
  return REASON_REDACTIONS.reduce((text, pattern) => text.replace(pattern, () => "…"), reason);
}

/** A description is the user's own text: left as written unless it names a location. */
const withoutLocation = (text: string): string =>
  namesAbsolutePath(text) ? redactReasonForCompanion(text) : text;

/** A model served from a file is named by the file; a catalog id stays. */
function withoutModelPath(model: unknown): unknown {
  if (!isRecord(model) || typeof model.id !== "string" || !namesAbsolutePath(model.id)) {
    return model;
  }
  return { ...model, id: model.id.split(/[\\/]/u).pop() ?? "" };
}

/** Grant rules, instructions and tool lists name Mac paths and commands; a phone reads kind labels. */
function withoutGrantRules(
  entry: Record<string, unknown>,
  locale: unknown
): Record<string, unknown> {
  const {
    grants: _grants,
    grantLastUsedAt: _lastUsed,
    grantSuggestions: _suggestions,
    script: _script,
    path: _path,
    prompt: _prompt,
    tools: _tools,
    ...rest
  } = entry;
  const grantLabels: unknown = entry.grantLabels;
  const labels = Array.isArray(grantLabels)
    ? grantLabels.map((grant: unknown): unknown =>
        isRecord(grant)
          ? { rule: "", label: grantKindLabel(asScalarString(grant.rule), locale) }
          : grant
      )
    : undefined;
  return {
    ...withoutRowPaths(rest),
    ...(typeof rest.description === "string"
      ? { description: withoutLocation(rest.description) }
      : {}),
    ...("model" in rest ? { model: withoutModelPath(rest.model) } : {}),
    ...(labels ? { grantLabels: labels } : {}),
    ...("triggers" in entry ? { triggers: withoutTriggerPaths(entry.triggers) } : {})
  };
}

/** The code of a skipped occurrence: its reason is always `code` or `code:detail`, never free text. */
function skipCode(status: unknown, reason: unknown): string[] {
  if (status !== "skipped" || typeof reason !== "string") return [];
  const code = reason.split(":", 1)[0]!;
  return /^[a-z_]+$/.test(code) ? [code] : [];
}

/** A run without what a dry run planned and the rules it used (commands, files, grants). */
function withoutRunDetails(run: unknown): unknown {
  if (!isRecord(run)) return run;
  const {
    wouldDo: _wouldDo,
    neededGrants: _needed,
    usedGrants: _used,
    reason,
    deliveryError: _delivery,
    ...rest
  } = run;
  // A reason is free text (a tool error names paths and commands): the phone reads codes.
  const codes = Array.isArray(rest.problems)
    ? rest.problems.flatMap((problem: unknown) =>
        isRecord(problem) && typeof problem.code === "string" ? [problem.code] : []
      )
    : skipCode(rest.status, reason);
  const withCodes = {
    ...shortReason(rest),
    ...(codes.length > 0 ? { reasonCodes: [...new Set(codes)] } : {})
  };
  return "problems" in withCodes
    ? { ...withCodes, problems: withoutDiagnosticPaths(withCodes.problems) }
    : withCodes;
}

/** The agents state a phone reads: no trigger paths, rules or workspace folder. */
function projectAgentsStatus(
  result: Record<string, unknown>,
  locale: unknown
): Record<string, unknown> {
  const { workspace: _workspace, ...rest } = result;
  // The phone answers once: no standing rule, no path prefix, and a label for what is asked
  // without the command or file it names.
  const withWaiting = mapList(rest, "waiting", (entry) => {
    if (!isRecord(entry)) return entry;
    const { rememberRule: _rule, rememberPathPrefix: _prefix, dryRun, ...kept } = entry;
    return {
      ...kept,
      // A dry run's question keeps the server's claim; the call's arguments stay home.
      ...(isRecord(dryRun)
        ? { dryRun: typeof dryRun.hint === "string" ? { hint: dryRun.hint } : {} }
        : {}),
      ...(typeof kept.toolLabel === "string"
        ? {
            toolLabel: toolKindLabel(
              typeof kept.toolName === "string" ? kept.toolName : undefined,
              locale
            )
          }
        : {}),
      ...(typeof kept.reason === "string" ? { reason: redactReasonForCompanion(kept.reason) } : {})
    };
  });
  const withAgents = mapList(withWaiting, "agents", (entry) =>
    isRecord(entry) ? withoutRowPaths(entry) : entry
  );
  // The folder and what the system said of it stay home; the code still says what is wrong.
  return mapList(withAgents, "triggerDiagnostics", (entry) => {
    if (!isRecord(entry)) return entry;
    const { subject: _folder, detail: _detail, ...kept } = entry;
    return { ...kept, message: "" };
  });
}

/** Definition diagnostics name Mac paths and parser errors: the phone gets the count and the source. */
function projectAgentList(
  result: Record<string, unknown>,
  locale: unknown
): Record<string, unknown> {
  const listed = mapList(result, "diagnostics", (entry) =>
    isRecord(entry) ? { path: "", source: entry.source, message: "" } : entry
  );
  return mapList(listed, "agents", (agent) =>
    isRecord(agent) ? withoutGrantRules(agent, locale) : agent
  );
}

const PHONE_AGENT_ANSWERS: Readonly<
  Record<string, (result: Record<string, unknown>, locale: unknown) => Record<string, unknown>>
> = {
  listAgents: projectAgentList,
  listAgentInbox: (result) => mapList(result, "runs", withoutRunDetails),
  getAgentsStatus: projectAgentsStatus,
  runAgent: withoutBlockedPaths,
  setAgentPaused: (result) => result,
  setAgentsPaused: (result) => result
};

/** The phone's form of an agents method's answer; undefined for any other method. */
export function projectAgentsResult(
  method: string,
  result: Record<string, unknown>,
  locale: unknown
): Record<string, unknown> | undefined {
  if (!Object.hasOwn(PHONE_AGENT_ANSWERS, method)) return undefined;
  const projected = PHONE_AGENT_ANSWERS[method]!(result, locale);
  // A thrown error is the answer's `error`: a file system's own words name the location.
  return typeof projected.error === "string"
    ? { ...projected, error: withoutLocation(projected.error) }
    : projected;
}
