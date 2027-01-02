// ── Pull request triggers ───────────────────────────────────────────────────
// Looks at the open pull requests of a code project and starts one run per
// pull request with news for a trigger. GitHub holds the content: what a busy
// or blocked agent could not take stays unremembered and is found again by the
// next look, so only the mark that it waits is kept in the ledger. No server
// and no webhook; `gh` is asked at the pace of the CI display.
import type { PullRequestTrigger } from "../sub-agent/pull-request-trigger.js";
import { listOpenPullRequests, readGithubLogin } from "../../tools/git/git-pr-list.js";
import type { OpenPullRequest } from "../../tools/git/git-pr-list.js";
import { PULL_REQUEST_POLL_IDLE_MS } from "../../tools/git/git-pr-poll.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { chatWrote } from "../pull-request-care/own-comments.js";
import { readNewPullRequestComments } from "../pull-request-care/pull-request-look.js";
import type { FailedCheck } from "../pull-request-care/pull-request-events.js";
import { dueStep, retryDelayMs, type DueStep } from "./due-policy.js";
import type { AgentRunRequest, AgentRunStart } from "./agent-run-start.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { DueKey, DueOccurrence } from "./agent-run-ledger-due.js";
import type { AgentTriggerDiagnosticWire } from "./agent-run-wire.js";
import type { ScheduledAgent } from "./agent-scheduler.js";
import { runPullRequestOf } from "./pull-request-run.js";
import {
  beginPullRequestWatch,
  commentsMayBeNew,
  judgePullRequest,
  parsePullRequestWatch,
  type PullRequestVerdict,
  type PullRequestWatch,
  type PullRequestWork
} from "./pull-request-watch.js";
import { triggerProblemText, type TriggerProblem } from "./trigger-diagnostic-text.js";

export interface PullRequestReads {
  list: typeof listOpenPullRequests;
  login: typeof readGithubLogin;
  comments: typeof readNewPullRequestComments;
}

export interface PullRequestTriggerDeps {
  agents(): ScheduledAgent[];
  home(agent: ScheduledAgent): { projectId: string; root: string };
  startRun(request: AgentRunRequest): Promise<AgentRunStart>;
  /** A paused agent forgets its watch: what happens meanwhile is not made up for. */
  paused(agent: ScheduledAgent): boolean;
  /** Only the scheduler's owner starts runs. */
  active(): boolean;
  /** Whether the agents' homes are code projects; a chat project has no pull requests. */
  codeProjects: boolean;
  ledger: Pick<
    AgentRunLedger,
    | "dueOccurrences"
    | "failedDue"
    | "noteDuePullRequest"
    | "pullRequestWatch"
    | "savePullRequestWatch"
    | "settleDue"
  >;
  /** Checks failed again after this run's work: its chat asks the user. */
  tellStuck(sessionId: string, pullRequest: number, checks: readonly FailedCheck[]): void;
  /** The pull request of these runs is merged or closed: their worktrees may go. */
  releaseWorktrees(sessionIds: readonly string[]): void;
  onDiagnostics(list: AgentTriggerDiagnosticWire[]): void;
  /** Test seam — production asks `gh`. */
  reads?: PullRequestReads;
}

const GITHUB: PullRequestReads = {
  list: listOpenPullRequests,
  login: readGithubLogin,
  comments: readNewPullRequestComments
};

/** One pull request trigger of one agent. */
interface Target {
  key: string;
  agent: ScheduledAgent;
  root: string;
  trigger: PullRequestTrigger;
}

/** Identity of a pull request trigger: its agent's run scope plus what it waits for. */
export function pullRequestTriggerKey(
  homeRoot: string,
  agent: string,
  trigger: PullRequestTrigger
): string {
  return [
    homeRoot,
    agent,
    trigger.kind,
    trigger.on.join(","),
    trigger.mine === true ? "mine" : ""
  ].join("\n");
}

export class AgentPullRequestTriggers {
  private readonly reads: PullRequestReads;
  private readonly logins = new Map<string, string>();
  private lookedAt = 0;
  private lookedFor = "";
  private looking = false;
  private again = false;
  private stopped = false;

  constructor(private readonly deps: PullRequestTriggerDeps) {
    this.reads = deps.reads ?? GITHUB;
  }

  stop(): void {
    this.stopped = true;
  }

  /** Looks when the last look is a poll interval old, or when there is a trigger it did not cover. */
  sync(): void {
    const targets = this.targets();
    if (!this.deps.codeProjects) {
      this.deps.onDiagnostics(
        targets.map((target) => this.diagnostic(target, { code: "pull_request_no_project" }))
      );
      return;
    }
    const wanted = targets.map((target) => target.key).join("\0");
    const fresh = Date.now() - this.lookedAt < PULL_REQUEST_POLL_IDLE_MS;
    if (fresh && wanted === this.lookedFor) return;
    void this.look(false);
  }

  /** The agent a pull request waits for may be free now. */
  serve(): void {
    if (this.deps.ledger.dueOccurrences({ kind: "pull_request" }).length > 0) void this.look(true);
  }

  private targets(): Target[] {
    return this.deps.agents().flatMap((agent) => {
      const { root } = this.deps.home(agent);
      return (agent.entry.triggers ?? []).flatMap((trigger) =>
        trigger.kind === "pull_request"
          ? [{ key: pullRequestTriggerKey(root, agent.entry.name, trigger), agent, root, trigger }]
          : []
      );
    });
  }

  private diagnostic(target: Target, problem: TriggerProblem): AgentTriggerDiagnosticWire {
    const { entry } = target.agent;
    return {
      agent: entry.name,
      title: entry.title ?? entry.name,
      projectId: this.deps.home(target.agent).projectId,
      ...problem,
      message: triggerProblemText(problem)
    };
  }

  private async look(force: boolean): Promise<void> {
    if (this.stopped || !this.deps.active()) return;
    if (this.looking) {
      this.again = this.again || force;
      return;
    }
    this.looking = true;
    try {
      const targets = this.targets();
      this.lookedAt = Date.now();
      this.lookedFor = targets.map((target) => target.key).join("\0");
      const problems: AgentTriggerDiagnosticWire[] = [];
      for (const root of new Set(targets.map((target) => target.root))) {
        problems.push(
          ...(await this.lookAtProject(
            root,
            targets.filter((target) => target.root === root),
            force
          ))
        );
      }
      this.deps.onDiagnostics(problems);
    } finally {
      this.looking = false;
    }
    if (this.again) {
      this.again = false;
      await this.look(true);
    }
  }

  /** One read of the project's pull requests serves all its triggers. Returns what kept it from looking. */
  private async lookAtProject(
    root: string,
    targets: readonly Target[],
    force: boolean
  ): Promise<AgentTriggerDiagnosticWire[]> {
    const awake = targets.filter((target) => {
      if (!this.deps.paused(target.agent)) return true;
      this.forget(target);
      return false;
    });
    if (awake.length === 0) return [];
    try {
      const { pullRequests, complete } = await this.reads.list(root);
      const login = awake.some((target) => target.trigger.mine) ? await this.loginOf(root) : "";
      for (const target of awake) {
        const open = target.trigger.mine
          ? pullRequests.filter((pullRequest) => pullRequest.author === login)
          : pullRequests;
        await this.serveTarget(target, open, { force, complete });
      }
      return [];
    } catch (error) {
      noteSuppressedError("agent-pull-request-triggers.look", error, "best-effort");
      const problem = {
        code: "pull_request_unreachable",
        detail: unknownErrorMessage(error)
      } as const;
      return awake.map((target) => this.diagnostic(target, problem));
    }
  }

  private async loginOf(root: string): Promise<string> {
    const known = this.logins.get(root);
    if (known) return known;
    const login = await this.reads.login(root);
    this.logins.set(root, login);
    return login;
  }

  private forget(target: Target): void {
    this.deps.ledger.savePullRequestWatch(target.key, null);
    this.deps.ledger.settleDue(this.waitingFor(target));
  }

  private waitingFor(target: Target): DueOccurrence[] {
    return this.deps.ledger.dueOccurrences({ kind: "pull_request", triggerKey: target.key });
  }

  private async serveTarget(
    target: Target,
    open: readonly OpenPullRequest[],
    options: { force: boolean; complete: boolean }
  ): Promise<void> {
    const { ledger } = this.deps;
    const stored = parsePullRequestWatch(ledger.pullRequestWatch(target.key));
    if (!stored) {
      const watch = beginPullRequestWatch(open, new Date());
      ledger.savePullRequestWatch(target.key, JSON.stringify(watch));
      return;
    }
    const watch = options.complete ? this.withoutClosed(target, stored, open) : stored;
    const waiting = new Map(this.waitingFor(target).map((row) => [row.target, row]));
    let busy = false;
    for (const pullRequest of open) {
      const number = String(pullRequest.status.number);
      const row = waiting.get(number);
      waiting.delete(number);
      const verdict = await this.judge(target, watch, pullRequest);
      if (verdict.work.length === 0) {
        if (row) ledger.settleDue([row]);
        if (verdict.stuck) this.tellStuck(watch, pullRequest, verdict.stuck);
        this.remember(target, watch, number, verdict.next);
        continue;
      }
      const early = !options.force && row !== undefined && row.nextAttemptAt > Date.now();
      if (early) continue;
      if (!row) ledger.noteDuePullRequest(this.dueKey(target, number), Date.now());
      if (busy) continue;
      const chat = await this.start(target, pullRequest, verdict.work, row?.attempts ?? 0);
      if (chat === undefined) busy = true;
      else {
        // Told together with what is remembered: a look that has to be repeated says it once.
        if (verdict.stuck) this.tellStuck(watch, pullRequest, verdict.stuck);
        const chats = [...verdict.next.chats, ...(chat ? [chat] : [])];
        this.remember(target, watch, number, { ...verdict.next, chats });
      }
    }
    if (options.complete) ledger.settleDue([...waiting.values()]);
  }

  private dueKey(target: Target, number: string): DueKey {
    return {
      projectRoot: target.root,
      agent: target.agent.entry.name,
      triggerKey: target.key,
      target: number
    };
  }

  private remember(
    target: Target,
    watch: PullRequestWatch,
    number: string,
    next: PullRequestVerdict["next"]
  ): void {
    if (JSON.stringify(watch.pullRequests[number]) === JSON.stringify(next)) return;
    watch.pullRequests[number] = next;
    this.deps.ledger.savePullRequestWatch(target.key, JSON.stringify(watch));
  }

  /** The watch without the pull requests that were merged or closed. */
  private withoutClosed(
    target: Target,
    watch: PullRequestWatch,
    open: readonly OpenPullRequest[]
  ): PullRequestWatch {
    const numbers = new Set(open.map((pullRequest) => String(pullRequest.status.number)));
    const entries = Object.entries(watch.pullRequests);
    const kept = entries.filter(([number]) => numbers.has(number));
    if (kept.length === entries.length) return watch;
    const next = { ...watch, pullRequests: Object.fromEntries(kept) };
    this.deps.ledger.savePullRequestWatch(target.key, JSON.stringify(next));
    const ended = entries.filter(([number]) => !numbers.has(number));
    this.deps.releaseWorktrees(ended.flatMap(([, known]) => known.chats));
    return next;
  }

  private tellStuck(
    watch: PullRequestWatch,
    pullRequest: OpenPullRequest,
    checks: readonly FailedCheck[]
  ): void {
    const { number } = pullRequest.status;
    const chat = watch.pullRequests[String(number)]?.chats.at(-1);
    if (chat) this.deps.tellStuck(chat, number, checks);
  }

  private async judge(
    target: Target,
    watch: PullRequestWatch,
    pullRequest: OpenPullRequest
  ): Promise<PullRequestVerdict> {
    const { number } = pullRequest.status;
    const known = watch.pullRequests[String(number)];
    const { on } = target.trigger;
    const comments =
      on.includes("commented") && commentsMayBeNew(known, pullRequest)
        ? await this.reads.comments(
            target.root,
            number,
            known?.memory.commentIds ?? [],
            watch.since,
            (body) => (known?.chats ?? []).some((chat) => chatWrote(chat, body))
          )
        : undefined;
    return judgePullRequest(on, known, pullRequest, comments);
  }

  /** Starts a run; its chat's id, "" when it can never run here, undefined when it has to wait. */
  private async start(
    target: Target,
    pullRequest: OpenPullRequest,
    work: readonly PullRequestWork[],
    attempts: number
  ): Promise<string | undefined> {
    const key = this.dueKey(target, String(pullRequest.status.number));
    let answer: AgentRunStart | undefined;
    try {
      answer = await this.deps.startRun({
        entry: target.agent.entry,
        project: target.agent.project,
        kind: "pull_request",
        pullRequest: runPullRequestOf(pullRequest, work)
      });
    } catch (error) {
      noteSuppressedError("agent-pull-request-triggers.start", error, "best-effort");
    }
    const step: DueStep = answer
      ? dueStep(answer, false)
      : { action: "retry", reason: "start_failed" };
    if (step.action === "retry") {
      const nextAttemptAt = Date.now() + retryDelayMs(attempts + 1);
      this.deps.ledger.failedDue([key], { nextAttemptAt, reason: step.reason });
      return undefined;
    }
    this.deps.ledger.settleDue([key]);
    return answer?.status === "started" ? answer.sessionId : "";
  }
}
