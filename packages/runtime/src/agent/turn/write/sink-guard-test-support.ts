/**
 * Runs tool calls the way a turn does — sink guard on the chain, airlock, real
 * handler, result recorded on the ledger — in a temp workspace, so a test sees
 * what is on disk afterwards and what the model and the user were told.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";

import type { EmbeddingProvider } from "../../../embeddings/embedding-provider.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../../provider/openai-compatible-gateway.js";
import { BUILTIN_TOOLS } from "../../../tools/agent-tools.js";
import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "../../../tools/definitions/handlers/builtin-tool-executor.js";
import { webFetchPageFromContent } from "../../../tools/web/web-fetch-result.js";
import { hostGitEnv, hostGitInspectArgs } from "../../../workspace/host-git.js";
import { prepareToolCallThroughAirlock } from "../../airlock/tool-airlock.js";
import type { PermissionController } from "../../permission/permission-ask-types.js";
import { createSinkWatchMiddleware } from "../../permission/sink-watch-middleware.js";
import { SinkGuard } from "../../provenance/sink-guard.js";
import { SinkWatch } from "../../provenance/sink-watch.js";
import { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import { composeMiddlewares } from "../../tool-middleware.js";
import { UNTRUSTED_RULE, writeWorkspace } from "./write-disk-test-support.js";

export { UNTRUSTED_RULE };

/**
 * A temp directory outside the workspace that the sandboxed shell can read: the
 * Linux sandbox puts its own directory over `/tmp`, never over `/var/tmp`.
 */
export function outsideDir(): Promise<string> {
  return makeTempDir("mokun-outside-", process.platform === "linux" ? "/var/tmp" : undefined);
}

/** A local git repository outside the workspace with `files` committed, to clone from. */
export async function sourceRepository(files: Record<string, string>): Promise<string> {
  const repo = await outsideDir();
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(repo, name)), { recursive: true });
    await writeFile(path.join(repo, name), text);
  }
  const author = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
  const git = (...args: string[]) =>
    execFileSync("git", hostGitInspectArgs([...author, ...args]), { cwd: repo, env: hostGitEnv() });
  git("init", "--quiet");
  git("add", ".");
  git("commit", "--quiet", "--no-gpg-sign", "-m", "add files");
  return repo;
}

export interface SinkTurnOptions {
  /** Text the chat read from outside before the turn; the rule by default, `false` for none. */
  untrusted?: string | false;
  /** The user's answer to a question; absent, there is no dialog. */
  answer?: boolean;
  /** The embedding model the guard compares meaning with; absent, shingles only. */
  provider?: EmbeddingProvider;
  /** The user's own messages. */
  trusted?: ProviderMessage[];
  /** An existing workspace to run in instead of a new one (`files` is then ignored). */
  root?: string;
  /** What `web_fetch` and `download_file` get for a URL. */
  page?: (url: string) => string;
  /** Test seam: the workspace is this folder of the temp directory that holds `files`. */
  rootSubdir?: string;
}

export interface SinkTurn {
  root: string;
  ledger: UntrustedContentLedger;
  guard: SinkGuard;
  /** The questions put to the user, in order. */
  asked: string[];
  /** A builtin tool call, as the model sends it; returns what the model reads. */
  run(name: string, args: Record<string, unknown>): Promise<string>;
  /** A tool of any name whose effect is `effect` (an MCP tool, a tool not in this build). */
  runAs(
    name: string,
    args: Record<string, unknown>,
    effect: () => Promise<string>
  ): Promise<string>;
  /** The file's text, undefined when it does not exist. */
  disk(name: string): Promise<string | undefined>;
}

function toolCall(name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id: "call_1", type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function executorDeps(root: string, options: SinkTurnOptions): BuiltinToolExecutorDeps {
  return {
    workspaceRoot: root,
    checkpointManager: { recordBeforeWrite: () => undefined, markShellActivity: () => undefined },
    webSearch: {
      search: () => Promise.resolve("[]"),
      fetchUrl: (url: string) =>
        Promise.resolve(webFetchPageFromContent(options.page?.(url) ?? "", url))
    }
  };
}

export async function sinkTurn(
  files: Record<string, string> = {},
  options: SinkTurnOptions = {}
): Promise<SinkTurn> {
  const root = options.root ?? path.join(await writeWorkspace(files), options.rootSubdir ?? "");
  await mkdir(root, { recursive: true });
  const ledger = new UntrustedContentLedger();
  if (options.untrusted !== false) ledger.noteAttachment(options.untrusted ?? UNTRUSTED_RULE);
  const asked: string[] = [];
  const guard = new SinkGuard({
    watch: new SinkWatch(() => [root], {
      foreign: (abs) => ledger.foreignMarks.arrivedFolderOf(abs) !== undefined
    }),
    ledger,
    trustedMessages: () => options.trusted ?? [],
    provider: () => options.provider,
    displayPath: (abs) => path.relative(root, abs)
  });
  await guard.beginRun();
  const controller: PermissionController | undefined =
    options.answer === undefined
      ? undefined
      : {
          ask: (_call, reason) => {
            asked.push(reason);
            return Promise.resolve(options.answer === true);
          }
        };
  const deps = executorDeps(root, options);
  const through = async (
    call: ProviderToolCall,
    effect: (call: ProviderToolCall) => Promise<string>
  ) => {
    const runner = composeMiddlewares(
      [createSinkWatchMiddleware({ guard, controller, workspaceRoot: () => root })],
      effect
    );
    const output = await runner(call);
    // As the turn does after the batch: the result enters the ledger, then the guard looks again.
    ledger.noteToolResultFlow(call.function.name, call.function.arguments, output, root);
    const late = await guard.settleUnasked();
    return late ? `${output}\n\n${late}` : output;
  };
  return {
    root,
    ledger,
    guard,
    asked,
    run: (name, args) =>
      through(toolCall(name, args), (call) => {
        const schema = BUILTIN_TOOLS.find((tool) => tool.function.name === name)?.function
          .parameters;
        return executeBuiltinTool(
          deps,
          prepareToolCallThroughAirlock(call, schema, "enforce").toolCall
        );
      }),
    runAs: (name, args, effect) => through(toolCall(name, args), effect),
    disk: async (name) => {
      const file = path.join(root, name);
      return existsSync(file) ? readFile(file, "utf8") : undefined;
    }
  };
}

/** Whether the model was told a change was undone. */
export function undone(output: string): boolean {
  return output.includes("[BLOCKED: untrusted_external_instruction]");
}
