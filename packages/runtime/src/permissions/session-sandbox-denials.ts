/**
 * What the sandbox stopped this chat's commands at, what a question offered to
 * open before a run needed it, and how the user answered. An escalate ask
 * offers to open exactly what was stopped.
 */

import type { SandboxDenialFacts, SandboxWidening } from "../sandbox/types.js";
import { PACKAGE_DOWNLOADS } from "../sandbox/network-policy.js";
import { asksRemoteSignedIn, segmentOperation } from "../sandbox/shell/git-segment.js";
import { segmentCommandWord } from "../sandbox/shell/shell-command-segments.js";
import { parseShell } from "../sandbox/shell/shell-parse.js";
import { isBlanketSafeCommandBase } from "../tools/shell/shell-read-only.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { downloadsPackages } from "./command-hosts.js";
import { isEmptyWidening } from "./session-shell-rules.js";

/** Denied commands remembered, newest last. @provenance cap */
const DENIED_COMMANDS_MAX = 8;
/** Hosts offered or refused remembered, newest last. @provenance cap */
const ANSWERED_HOSTS_MAX = 64;

function noteNewest(into: Set<string>, entries: readonly string[]): void {
  for (const entry of entries) {
    into.delete(entry);
    into.add(entry);
  }
  while (into.size > ANSWERED_HOSTS_MAX) into.delete(into.values().next().value!);
}

/**
 * The programs a command line runs: the command word of every command on it,
 * without the tools that only look, move or wait. A model that escalates
 * rarely repeats the denied line word for word (`python manage.py check`
 * becomes `cd … && python manage.py check && python manage.py test …`); what
 * stays the same is the program the sandbox stopped.
 */
export function programsOf(command: string): Set<string> {
  return programSegments(command, segmentCommandWord);
}

/** The same commands by what they do (`segmentOperation`): what a denial of one says about another. */
function operationsOf(command: string): Set<string> {
  return programSegments(command, segmentOperation);
}

function programSegments(
  command: string,
  nameOf: (segment: string) => string | undefined
): Set<string> {
  const names = new Set<string>();
  try {
    for (const unit of parseShell(command).units) {
      if (unit.kind !== "command") continue;
      const word = segmentCommandWord(unit.text);
      if (word && word !== "cd" && word !== "sleep" && !isBlanketSafeCommandBase(word)) {
        const name = nameOf(unit.text);
        if (name) names.add(name);
      }
    }
  } catch (error) {
    // The parser gives up on a line of thousands of chained commands: nothing is offered for it.
    noteSuppressedError("session-sandbox-denials.programSegments", error, "probe");
    names.clear();
  }
  return names;
}

export interface SandboxDenialsState {
  denied: Array<[string, SandboxWidening]>;
  answered?: string[];
  refused?: string[];
  signInClosed?: string[];
}

const entriesOf = (widening: SandboxWidening): string[] => [
  ...widening.credentialFiles,
  ...widening.hosts
];

export class SandboxDenials {
  /** What each stopped line was stopped at. */
  readonly byLine: Map<string, SandboxWidening>;
  /** Files and hosts the user answered for and no later denial named again. */
  private readonly answered: Set<string>;
  /** Hosts a question named because its command spells them out. */
  private readonly offered = new Set<string>();
  /** Lines that ran with what their question opened: opening it again would not help them. */
  private readonly opened = new Set<string>();
  /** Hosts the user said no to and has not allowed since. */
  private readonly refused: Set<string>;
  /** Operations that failed for the user's sign-in: an opened host would not help them. */
  private readonly signInClosed: Set<string>;
  /** Refused since the user last wrote: no command asks about them again. */
  private readonly justRefused = new Set<string>();

  constructor(saved?: SandboxDenialsState) {
    this.byLine = new Map(saved?.denied);
    this.answered = new Set(saved?.answered);
    this.refused = new Set(saved?.refused);
    this.signInClosed = new Set(saved?.signInClosed);
  }

  note(facts: SandboxDenialFacts, line: string): void {
    if (facts.signInClosed) {
      const asking = programSegments(line, (text) =>
        asksRemoteSignedIn(text) ? segmentOperation(text) : undefined
      );
      for (const operation of asking) this.signInClosed.add(operation);
    }
    if (isEmptyWidening(facts)) return;
    for (const entry of entriesOf(facts)) this.answered.delete(entry);
    const before = this.byLine.get(line);
    this.byLine.delete(line);
    this.byLine.set(line, {
      credentialFiles: [...new Set([...(before?.credentialFiles ?? []), ...facts.credentialFiles])],
      hosts: [...new Set([...(before?.hosts ?? []), ...facts.hosts])]
    });
    while (this.byLine.size > DENIED_COMMANDS_MAX) {
      this.byLine.delete(this.byLine.keys().next().value!);
    }
  }

  /** The user said yes (`openedFor` that line) or no to these: an ask about something else names them no more. */
  noteAnswered(widening: SandboxWidening, openedFor?: string): void {
    if (openedFor !== undefined) noteNewest(this.opened, [openedFor.trim()]);
    for (const entry of entriesOf(widening)) this.answered.add(entry);
  }

  noteOffered(hosts: readonly string[]): void {
    noteNewest(this.offered, hosts);
  }

  noteRefused(hosts: readonly string[]): void {
    noteNewest(this.refused, hosts);
    noteNewest(this.justRefused, hosts);
  }

  liftRefusal(hosts: readonly string[]): void {
    for (const host of hosts) {
      this.refused.delete(host);
      this.justRefused.delete(host);
    }
  }

  /** The user wrote again, so a question about a refused host may be what they want now. */
  userWrote(): void {
    this.justRefused.clear();
  }

  /** The hosts of `asked` the user refused since they last wrote. */
  justRefusedOf(asked: readonly string[]): string[] {
    return asked.filter((host) => this.justRefused.has(host));
  }

  refusedHosts(): string[] {
    return [...this.refused];
  }

  /** A denial named the entry, or a question offered it: what a yes may open. */
  mayOpen(kind: keyof SandboxWidening, entry: string): boolean {
    return this.names(kind, entry) || (kind === "hosts" && this.offered.has(entry));
  }

  names(kind: keyof SandboxWidening, entry: string): boolean {
    return [...this.byLine.values()].some((facts) => facts[kind].includes(entry));
  }

  /**
   * What the denials of this line, or of another line with one of its programs,
   * named and `allowed` does not hold yet. Something the user already answered
   * for stays out unless this very line was stopped at it or spells it out. A
   * line that installs packages spells out their registries, whatever stopped it.
   * No host is offered to an operation that failed for the user's sign-in.
   */
  pending(command: string, allowed: SandboxWidening): SandboxWidening {
    const asked = command.trim();
    const operations = operationsOf(asked);
    const own = this.byLine.get(asked);
    const related = [...this.byLine].filter(
      ([line]) => line === asked || [...operationsOf(line)].some((name) => operations.has(name))
    );
    const open = (kind: keyof SandboxWidening): string[] => {
      const wanted = (entry: string): boolean =>
        !allowed[kind].includes(entry) &&
        (!this.answered.has(entry) ||
          // A yes for one run says nothing about the next line that needs the registries.
          (entry === PACKAGE_DOWNLOADS && !this.opened.has(asked)) ||
          own?.[kind].includes(entry) === true ||
          asked.includes(entry));
      return [...new Set(related.flatMap(([, facts]) => facts[kind]).filter(wanted))];
    };
    if ([...operations].some((name) => this.signInClosed.has(name))) {
      return { credentialFiles: open("credentialFiles"), hosts: [] };
    }
    const hosts = open("hosts");
    const downloads =
      !allowed.hosts.includes(PACKAGE_DOWNLOADS) &&
      !hosts.includes(PACKAGE_DOWNLOADS) &&
      !this.opened.has(asked) &&
      operations.size > 0 &&
      downloadsPackages(asked);
    return {
      credentialFiles: open("credentialFiles"),
      hosts: downloads ? [...hosts, PACKAGE_DOWNLOADS] : hosts
    };
  }

  snapshot(): SandboxDenialsState {
    return {
      denied: [...this.byLine].map(([line, facts]) => [line, structuredClone(facts)]),
      answered: [...this.answered],
      refused: [...this.refused],
      signInClosed: [...this.signInClosed]
    };
  }
}
