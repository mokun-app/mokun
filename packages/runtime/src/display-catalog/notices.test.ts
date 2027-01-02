import { describe, expect, it } from "vitest";

import {
  START_FAILED_SOURCES,
  type NoticeArgsByKind,
  type NoticeKind
} from "../contracts/agent-state.js";
import { DISPLAY_LOCALES } from "../utils/display-locale.js";
import { localizeWireMessages } from "../agent/presentation/localize-wire.js";
import { localizeNoticeMessage, NOTICE_CATALOGS, renderNoticeText } from "./notices.js";

/** One live-shaped notice per kind — the base text each rendered before WP4.2b, byte for byte. */
const SAMPLES: { [K in NoticeKind]: [NoticeArgsByKind[K], string] } = {
  database_set_aside: [
    { database: "sessions.db", movedTo: "/tmp/sessions.db.corrupt-1", recovered: true },
    "sessions.db was damaged and has been set aside at /tmp/sessions.db.corrupt-1 (kept untouched). Mokun recovered what was readable into a new file."
  ],
  database_newer: [
    { database: "sessions.db", found: 9, supported: 3 },
    "sessions.db comes from a newer Mokun (schema 9; this version understands up to 3). It is opened read-only and not changed. Update Mokun to use it fully."
  ],
  database_migration_failed: [
    { database: "memories.db", error: "disk full", backup: "/tmp/memories.db.pre-migration" },
    "Updating memories.db failed: disk full. A copy from before the update is at /tmp/memories.db.pre-migration. The data was not changed; Mokun tries again at the next start."
  ],
  hook_not_run: [
    { hooks: "- UserPromptSubmit (exit 127)" },
    "A hook could not run, so its check did not happen\n- UserPromptSubmit (exit 127)"
  ],
  hook_blocked_prompt: [{ reason: "no secrets" }, "Project hook blocked the prompt: no secrets"],
  hook_blocked_steer: [{}, "Project hook blocked the queued message: blocked"],
  hook_message: [{ message: "lint ran" }, "Project hook: lint ran"],
  hooks_off: [
    { count: 5 },
    "5 hooks of this project do not run until you allow them: project settings, Hooks."
  ],
  skill_hook_consent: [
    { skill: "evil", reason: "unpinnable", detail: "EACCES" },
    'Skill "evil": its hooks stay off — Mokun could not pin the package (EACCES). Nothing was approved; Mokun asks again the next time the skill is activated.'
  ],
  start_failed: [
    { source: "queued_message", detail: "Error: boom" },
    "[Error starting queued message: Error: boom]"
  ],
  run_failed: [
    { errorKind: "quota_exhausted", detail: "No credits left: top up" },
    "Error: No credits left: top up"
  ],
  turn_discarded: [
    { variant: "withdrew", code: "verification_incomplete" },
    "Mokun withdrew the completed answer — verification incomplete — and is retrying this turn."
  ],
  resuming: [{}, "↻ Resuming task…"],
  run_interrupted: [
    {},
    "⚠ Mokun was closed before this answer was finished. Part of it may be missing."
  ],
  run_stopped: [{}, "Stopped by you. What was done so far stays."],
  compaction_no_history: [
    {},
    "No live session history to compact yet. Continue the conversation, then run /compact again."
  ],
  compaction_busy: [
    {},
    "Cannot compact while a turn is running. Stop or wait for the turn to finish, then run /compact."
  ],
  compaction_done: [
    { compacted: false },
    "Nothing to compact — there is not enough older context beyond the recent keep window."
  ],
  compaction_failed: [{ error: "busy" }, "Compaction failed: busy"],
  context_compacted: [{ status: "completed" }, "Context compacted"],
  agent_started: [
    { title: "Morning overview", sessionId: "s-1" },
    "Started automation “Morning overview”"
  ],
  session_request_unanswered: [
    { chat: "Release notes", reason: "cancelled" },
    "“Release notes” sent no reply to your request: its run was stopped."
  ],
  session_request_waiting: [
    { chat: "Release notes", reason: "permission" },
    "“Release notes” is stuck on your request: it waits for you to answer a permission ask."
  ],
  agent_script_result: [
    { command: "echo hi", exitCode: 0, output: "hi" },
    "Script finished (exit code 0)\n\n```\n$ echo hi\nhi\n```"
  ],
  session_restored: [{ session: "s-123", messages: 42 }, "Session s-123 restored (42 messages)."],
  chat_forked: [{ fromWorktree: false }, "Forked from another chat. Both work on the same files."],
  pull_request_care: [
    { number: 42, news: "stuck", checks: "unit-tests" },
    "Failed again in #42 after a fix: unit-tests. Write here how to go on."
  ],
  worktree_merged: [
    { branch: "frost", base: "main" },
    "Merged frost into main. This chat now works in the project folder."
  ],
  worktree_discarded: [
    { branch: "frost", branchKept: true },
    "Worktree discarded. This chat now works in the project folder. The branch frost is still there."
  ],
  checkpoint_restored: [
    {
      filesChanged: 3,
      runs: 2,
      conversationRewound: true,
      notRestored: 1,
      notRestoredFiles: "a.ts: EPERM",
      shellRan: true
    },
    "⏪ Checkpoint restored — 3 file changes undone in 2 runs, conversation rewound. ⚠️ Not restored: a.ts: EPERM ⚠️ Shell commands also ran in the undone runs — file changes they made were NOT undone."
  ],
  checkpoint_kept: [
    { keptFiles: "src/notes.txt; todo.md" },
    "Your newer changes were kept in: src/notes.txt; todo.md"
  ],
  checkpoint_commits_stay: [
    { commits: "4f2a91c Add a day pass" },
    "Commits made since then stay: 4f2a91c Add a day pass."
  ],
  checkpoint_still_running: [
    { commands: "npm run dev" },
    "Still running since then: npm run dev. It may not work with the restored files until it is started again."
  ],
  command_unavailable: [{ command: "deploy" }, "Command /deploy is no longer available."],
  mcp_prompt_unavailable: [
    { command: "gh__review" },
    "MCP prompt /gh__review is not available here."
  ],
  mcp_prompt_failed: [
    { command: "gh__review", error: "timeout" },
    "MCP prompt /gh__review failed: timeout"
  ],
  mcp_callback_port_busy: [
    { server: "notion", port: 53682 },
    "MCP server notion: port 53682 is busy, so sign-in uses another port. If the server accepts only one redirect URI, close the app using port 53682 or change callbackPort."
  ],
  mcp_sign_in_required: [
    { server: "notion", reason: "token_rejected" },
    "Connector notion needs you to sign in again. Mokun did not open a browser; sign in from the Connectors page."
  ]
};

const KINDS = Object.keys(SAMPLES) as NoticeKind[];

/** Failure notices read "title, colon, detail" outside the base language (Mac `failureNoticePresentation`). */
const FAILURES: ReadonlyArray<[NoticeKind, string]> = [
  ["start_failed", "Error: boom"],
  ["mcp_prompt_failed", "timeout"],
  ["compaction_failed", "busy"]
];

/** The separator a language puts between a failure's title and its detail. */
const TITLE_SEPARATOR = /\u202f?: |：/;

describe("notice display catalog", () => {
  it("renders the base text byte for byte as before", () => {
    for (const kind of KINDS) {
      const [args, text] = SAMPLES[kind];
      expect(renderNoticeText("en", kind, args), kind).toBe(text);
    }
  });

  it("keeps every start_failed source's base text", () => {
    const base = (source: NoticeArgsByKind["start_failed"]["source"]) =>
      renderNoticeText("en", "start_failed", { source, detail: "x" });
    expect(base("stream")).toBe("[Error starting stream: x]");
    expect(base("session_message")).toBe("[Error starting a message from another session: x]");
    expect(base("side_task")).toBe("[Error starting the suggested task: x]");
    expect(base("brief")).toBe("The design brief could not be sent yet: x");
    expect(base("brief_files")).toBe("Not attached to the design brief: x");
    for (const locale of DISPLAY_LOCALES.filter((value) => value !== "en")) {
      for (const source of START_FAILED_SOURCES) {
        expect(
          renderNoticeText(locale, "start_failed", { source, detail: "x" }),
          `${locale} ${source}`
        ).toMatch(/x$/);
      }
    }
  });

  it("carries every notice in every catalog language", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const kind of KINDS) {
        const text = renderNoticeText(locale, kind, SAMPLES[kind][0]);
        expect(text?.trim(), `${locale} ${kind}`).toBeTruthy();
      }
    }
  });

  it("names the files a rewind kept in every catalog language", () => {
    for (const locale of DISPLAY_LOCALES) {
      const args = SAMPLES.checkpoint_kept[0];
      expect(renderNoticeText(locale, "checkpoint_kept", args), locale).toContain(args.keptFiles);
    }
  });

  it("translates every notice whose text is not just its own args", () => {
    const passThrough = new Set<NoticeKind>(["run_failed"]);
    for (const locale of DISPLAY_LOCALES.filter((value) => value !== "en")) {
      for (const kind of KINDS.filter((value) => !passThrough.has(value))) {
        expect(renderNoticeText(locale, kind, SAMPLES[kind][0]), `${locale} ${kind}`).not.toBe(
          SAMPLES[kind][1]
        );
      }
    }
  });

  it("writes failures as a short title and the detail, without the legacy dressing", () => {
    for (const locale of DISPLAY_LOCALES.filter((value) => value !== "en")) {
      for (const [kind, detail] of FAILURES) {
        const text = renderNoticeText(locale, kind, SAMPLES[kind][0]) ?? "";
        expect(text, `${locale} ${kind}`).not.toMatch(/^\[|\]$|^Error:/);
        const [title = "", ...rest] = text.split(TITLE_SEPARATOR);
        expect(rest.join(": "), `${locale} ${kind}`).toContain(detail);
        expect(title.trim().length, `${locale} ${kind} title`).toBeGreaterThanOrEqual(4);
        expect(title.trim().length, `${locale} ${kind} title`).toBeLessThanOrEqual(48);
      }
      expect(renderNoticeText(locale, "run_failed", SAMPLES.run_failed[0])).toBe(
        "No credits left: top up"
      );
    }
  });

  it("has a table for exactly the catalog languages", () => {
    expect(Object.keys(NOTICE_CATALOGS).sort()).toEqual([...DISPLAY_LOCALES].sort());
  });
});

describe("transport retry notices", () => {
  const retry = (failure: "stream_dropped" | "rate_limited" | "not_serving") =>
    ({ variant: "provider_retry", failure, seconds: 4, attempt: 2, limit: 6 }) as const;
  const tooLong = { variant: "provider_wait_too_long", seconds: 900, maxSeconds: 300 } as const;

  it("names the replaced message count on a completed context_compacted row", () => {
    const at = (locale: Parameters<typeof renderNoticeText>[0], n?: number) =>
      renderNoticeText(locale, "context_compacted", {
        status: "completed",
        ...(n === undefined ? {} : { replacedMessages: n })
      });
    expect(at("en", 38)).toBe("Context compacted · 38 messages");
    expect(at("en", 1)).toBe("Context compacted · 1 message");
    expect(at("de", 38)).toBe("Kontext komprimiert · 38 Nachrichten");
    expect(at("de", 1)).toBe("Kontext komprimiert · 1 Nachricht");
    expect(at("fr", 38)).toBe("Contexte compacté · 38 messages");
    expect(at("es", 38)).toBe("Contexto compactado · 38 mensajes");
    expect(at("ja", 38)).toBe("コンテキストを圧縮しました · 38 件");
    expect(at("zh-Hans", 38)).toBe("上下文已压缩 · 38 条消息");
    expect(at("en", 0)).toBe("Context compacted");
    expect(at("en")).toBe("Context compacted");
  });

  it("renders each retry failure in en and de with its numbers", () => {
    expect(renderNoticeText("en", "turn_discarded", retry("stream_dropped"))).toBe(
      "Provider stream dropped. Mokun is retrying in 4s (attempt 2/6)."
    );
    expect(renderNoticeText("en", "turn_discarded", retry("rate_limited"))).toBe(
      "Provider rate limit reached. Mokun is retrying in 4s (attempt 2/6)."
    );
    expect(renderNoticeText("en", "turn_discarded", retry("not_serving"))).toBe(
      "Provider is not answering. Mokun is retrying in 4s (attempt 2/6)."
    );
    expect(renderNoticeText("de", "turn_discarded", retry("stream_dropped"))).toBe(
      "Die Verbindung zum Anbieter ist abgebrochen. Mokun versucht es in 4 s erneut (Versuch 2/6)."
    );
    expect(renderNoticeText("de", "turn_discarded", retry("rate_limited"))).toContain(
      "Anfragelimit"
    );
    expect(renderNoticeText("de", "turn_discarded", retry("not_serving"))).toContain(
      "antwortet nicht"
    );
  });

  it("renders the too-long Retry-After in en and de", () => {
    expect(renderNoticeText("en", "turn_discarded", tooLong)).toBe(
      "The provider asked to wait 900s before the next request, longer than the 300s Mokun waits."
    );
    expect(renderNoticeText("de", "turn_discarded", tooLong)).toBe(
      "Der Anbieter verlangt 900 s Wartezeit bis zur nächsten Anfrage – länger als die 300 s, die Mokun wartet."
    );
  });

  it("carries the numbers in every language and never the raw error", () => {
    for (const locale of DISPLAY_LOCALES) {
      const text = renderNoticeText(locale, "turn_discarded", retry("stream_dropped")) ?? "";
      expect(text, locale).toMatch(/4/);
      expect(text, locale).toMatch(/2\/6/);
      expect(renderNoticeText(locale, "turn_discarded", tooLong), locale).toMatch(/900.*300/);
    }
  });

  it("keeps the stored text when the args lack the numbers", () => {
    expect(
      renderNoticeText("de", "turn_discarded", {
        variant: "provider_retry",
        failure: "rate_limited"
      })
    ).toBeUndefined();
  });
});

describe("notice localizer on the wire", () => {
  const live = {
    id: "n1",
    role: "system",
    text: "Command /deploy is no longer available.",
    noticeKind: "command_unavailable",
    noticeArgs: { command: "deploy" }
  };

  it("shows each connection its language and leaves the base untouched", () => {
    expect(localizeNoticeMessage(live, "en")).toBe(live);
    expect(localizeNoticeMessage(live, "de")).toEqual({
      ...live,
      text: "Befehl /deploy ist nicht mehr verfügbar."
    });
    expect(live.text).toBe("Command /deploy is no longer available.");
  });

  it("keeps the stored text of a notice whose args cannot render it", () => {
    const legacy = { id: "n2", role: "system", text: "Error: quota", noticeKind: "run_failed" };
    expect(localizeNoticeMessage(legacy, "de")).toBe(legacy);
    const plain = { id: "n3", role: "system", text: "harness note" };
    expect(localizeNoticeMessage(plain, "ja")).toBe(plain);
    const unknown = { id: "n4", role: "system", text: "x", noticeKind: "future_kind" };
    expect(localizeNoticeMessage(unknown, "fr")).toBe(unknown);
  });

  it("is registered for every connection's state", () => {
    const [localized] = localizeWireMessages([live], "zh-Hans");
    expect(localized).toMatchObject({ text: "命令 /deploy 已不可用。" });
  });
});

describe("session request notices", () => {
  it("render in every catalog language, naming the chat", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const reason of ["completed", "blocked", "failed", "cancelled", "ended"]) {
        const text = renderNoticeText(locale, "session_request_unanswered", {
          chat: "Release notes",
          reason
        });
        expect(text, `${locale} ${reason}`).toContain("Release notes");
      }
      for (const reason of ["permission", "answer"]) {
        const text = renderNoticeText(locale, "session_request_waiting", {
          chat: "Release notes",
          reason
        });
        expect(text, `${locale} ${reason}`).toContain("Release notes");
      }
    }
  });
});
