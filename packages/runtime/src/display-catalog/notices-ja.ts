/** Notice texts in Japanese (display catalog). */

import { displayInline } from "../utils/skill-hook-display.js";
import {
  checkpointParts,
  compactedCount,
  consentParts,
  discardParts,
  migrationFailedParts,
  newerDatabaseParts,
  portBusyParts,
  pullRequestCareText,
  signInParts,
  setAsideParts,
  sessionParts,
  startFailedParts,
  textArg,
  withTexts,
  type NoticeCatalog,
  type StartFailedTitles,
  scriptBlock,
  scriptResultParts,
  sessionRequestParts,
  countArg
} from "./notice-catalog-types.js";
import { renderStepPhrase } from "./step-phrases.js";

const START_FAILED: StartFailedTitles = {
  stream: "応答を開始できませんでした",
  queued_message: "送信待ちのメッセージを開始できませんでした",
  session_message: "別のセッションからのメッセージを開始できませんでした",
  side_task: "提案されたタスクを開始できませんでした",
  pull_request: "プルリクエストの作業を開始できませんでした",
  brief: "依頼内容をまだ送信できませんでした",
  brief_files: "依頼内容に添付できなかったファイル"
};

export const NOTICES_JA: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) => `フックを実行できなかったため、チェックは行われていません。\n${hooks}`
    ),
  hook_blocked_prompt: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) => `プロジェクトのフックがメッセージをブロックしました：${reason}`
    ) ?? "プロジェクトのフックがメッセージをブロックしました。",
  hook_blocked_steer: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) => `プロジェクトのフックが送信待ちのメッセージをブロックしました：${reason}`
    ) ?? "プロジェクトのフックが送信待ちのメッセージをブロックしました。",
  hook_message: (a) =>
    withTexts(a, ["message"], ({ message }) => `プロジェクトのフック：${message}`),
  hooks_off: (a) => {
    const n = countArg(a, "count");
    if (n === undefined) return undefined;
    return `このプロジェクトのフック ${n} 件は、許可するまで実行されません。プロジェクト設定の「フック」で許可できます。`;
  },
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "確認の表示後にパッケージが変更されました"
        : p.reason === "unpinnable"
          ? `パッケージを固定できませんでした（${p.detail}）`
          : `パッケージをコピーできませんでした（${p.detail}）`;
    return `スキル「${displayInline(p.skill, 120)}」のフックはオフのままです（${displayInline(why, 400)}）。承認は行われていません。次にスキルが有効になった際に再度確認します。`;
  },
  start_failed: (a) => {
    const p = startFailedParts(a);
    return p && `${START_FAILED[p.source]}：${p.detail}`;
  },
  run_failed: (a) => renderStepPhrase("ja", a.copy) ?? textArg(a, "detail"),
  turn_discarded: (a) => {
    const p = discardParts(a);
    if (!p) return undefined;
    if (p.variant === "reason") return renderStepPhrase("ja", p.copy) ?? p.reason;
    if (p.variant === "provider_retry") {
      const lead = {
        stream_dropped: "プロバイダとの接続が切断されました",
        rate_limited: "プロバイダのレート制限に達しました",
        not_serving: "プロバイダが応答していません"
      }[p.failure];
      return `${lead}。${p.seconds} 秒後に再試行します（${p.attempt}/${p.limit} 回目）。`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `プロバイダから次のリクエストまで ${p.seconds} 秒の待機を求められましたが、Mokun の最大待機時間は ${p.maxSeconds} 秒です。`;
    }
    if (p.variant === "retrying") return `このターンを再試行しています（${p.code}）。`;
    return p.code === undefined
      ? "完了した回答を取り下げ、このターンを再試行しています。"
      : `完了した回答を取り下げ（${p.code}）、このターンを再試行しています。`;
  },
  resuming: () => "↻ タスクを再開しています…",
  run_interrupted: () =>
    "⚠ この回答が完了する前に Mokun が終了しました。一部が欠けている可能性があります。",
  run_stopped: () => "手動で停止しました。ここまでの作業は残ります。",
  compaction_no_history: () =>
    "圧縮できるセッション履歴がまだありません。会話を続けてから、もう一度 /compact を実行してください。",
  compaction_busy: () =>
    "ターンの実行中は圧縮できません。停止するか完了を待ってから /compact を実行してください。",
  compaction_done: (a) =>
    a.compacted === true
      ? "コンテキストを圧縮しました。古いターンは要約にまとめられ、直近のターンはそのまま保持されています。以前の正確な内容が必要な場合は、ファイルを読み直してください。"
      : "圧縮する対象がありません。直近の保持範囲を超える古いコンテキストが十分にありません。",
  compaction_failed: (a) => withTexts(a, ["error"], ({ error }) => `圧縮に失敗しました：${error}`),
  context_compacted: (a) => {
    if (a.status === "running") return "コンテキストを圧縮しています…";
    if (a.status === "failed") return "コンテキストの圧縮に失敗しました";
    const n = compactedCount(a);
    return n === undefined ? "コンテキストを圧縮しました" : `コンテキストを圧縮しました · ${n} 件`;
  },
  agent_started: (a) =>
    withTexts(
      a,
      ["title"],
      ({ title }) => `オートメーション「${displayInline(title, 120)}」を開始しました`
    ),
  session_request_unanswered: (a) => {
    const p = sessionRequestParts(a);
    const how =
      p &&
      (
        {
          completed: "実行が完了しました",
          blocked: "実行がブロックされました",
          failed: "実行に失敗しました",
          cancelled: "実行が停止されました",
          ended: "実行が終了しました"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `「${displayInline(p.chat, 120)}」`;
    return `${chat}からリクエストへの返信がありませんでした（${how}）。`;
  },
  session_request_waiting: (a) => {
    const p = sessionRequestParts(a);
    const what =
      p &&
      ({ permission: "許可の確認", answer: "質問" } as Record<string, string | undefined>)[
        p.reason
      ];
    if (!p || what === undefined) return undefined;
    const chat = `「${displayInline(p.chat, 120)}」`;
    return `${chat}はリクエストの処理で待機中です（${what}への回答を待っています）。`;
  },
  agent_script_result: (a) => {
    const p = scriptResultParts(a);
    return (
      p &&
      `スクリプトが終了しました（終了コード ${p.exitCode}）\n\n${scriptBlock(p.command, p.output)}`
    );
  },
  session_restored: (a) => {
    const p = sessionParts(a);
    return p && `セッション ${p.session} を復元しました（${p.messages} 件のメッセージ）。`;
  },
  pull_request_care: (a) =>
    pullRequestCareText(a, {
      ready: (n) => `#${n} はマージできます。`,
      conflict: (n) => `#${n} はベースブランチと競合しています。解決方法をここに書いてください。`,
      merged: (n) => `#${n} はマージされました。Mokun による対応は終了しました。`,
      closed: (n) => `#${n} はクローズされました。Mokun による対応は終了しました。`,
      stopped: (n) => `#${n} への Mokun による対応を終了しました。`,
      stuck: (n, c) => `#${n} で修正後に再び失敗しました：${c}。続け方をここに書いてください。`
    }),
  chat_forked: (a) =>
    a.fromWorktree === true
      ? "専用のワークツリーで動くチャットから分岐しました。このチャットはプロジェクトフォルダで作業します。"
      : "別のチャットから分岐しました。どちらも同じファイルで作業します。",
  worktree_merged: (a) =>
    `${textArg(a, "branch")} を ${textArg(a, "base")} にマージしました。このチャットは今後プロジェクトフォルダで作業します。`,
  worktree_discarded: (a) =>
    "ワークツリーを破棄しました。このチャットは今後プロジェクトフォルダで作業します。" +
    (a.branchKept === true ? `ブランチ ${textArg(a, "branch")} は残っています。` : ""),
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      (p.filesChanged === 0
        ? "⏪ チェックポイントを復元しました：元に戻すファイル変更はありませんでした"
        : `⏪ チェックポイントを復元しました：${p.runs} 回の実行による ${p.filesChanged} 件のファイル変更を元に戻しました`) +
      (p.rewound ? "（会話も巻き戻しました）" : "") +
      (p.files !== undefined ? `。⚠️ 復元できなかったファイル：${p.files}` : "。") +
      (p.shellRan
        ? " ⚠️ 元に戻した実行ではシェルコマンドも実行されていますが、コマンドによるファイル変更は元に戻されていません。"
        : "")
    );
  },
  checkpoint_commits_stay: (a) =>
    withTexts(
      a,
      ["commits"],
      ({ commits }) => `それ以降のコミットはそのまま残ります：${commits}。`
    ),
  checkpoint_still_running: (a) =>
    withTexts(
      a,
      ["commands"],
      ({ commands }) =>
        `その後も実行中：${commands}。復元したファイルで正しく動かすには、再起動が必要な場合があります。`
    ),
  checkpoint_kept: (a) =>
    withTexts(
      a,
      ["keptFiles"],
      ({ keptFiles }) => `次のファイルでは、より新しい自分の変更を保持しました：${keptFiles}`
    ),
  command_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `コマンド /${command} は利用できなくなりました。`),
  mcp_prompt_unavailable: (a) =>
    withTexts(
      a,
      ["command"],
      ({ command }) => `MCP プロンプト /${command} はここでは利用できません。`
    ),
  mcp_prompt_failed: (a) =>
    withTexts(
      a,
      ["command", "error"],
      ({ command, error }) => `MCP プロンプト /${command} が失敗しました：${error}`
    ),
  mcp_callback_port_busy: (a) => {
    const p = portBusyParts(a);
    return (
      p &&
      `MCP サーバ ${p.server}：ポート ${p.port} が使用中のため、サインインには別のポートを使用します。サーバがリダイレクト URI を 1 つしか受け付けない場合は、ポート ${p.port} を使用しているアプリを閉じるか、callbackPort を変更してください。`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `コネクタ ${p.server} は、システムのセキュアストレージにアクセスできなかったため、保存済みのサインイン情報を使用できませんでした。サインイン情報は保持されていますが、状態が続く場合はコネクタ画面からサインインし直してください。`
        : `コネクタ ${p.server} は再度サインインが必要です。ブラウザは自動で開いていないため、コネクタ画面からサインインしてください。`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} が破損していたため、元のファイルは変更せず ${p.movedTo} へ退避しました。${p.recovered ? "読み取れた内容は新しいファイルに復元しました。" : "新しい空のファイルを作成しました。"}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} は新しいバージョンの Mokun で作成されています（スキーマ ${p.found}、現在のバージョンは ${p.supported} まで対応）。変更せず読み取り専用で開きます。すべての機能を使うには Mokun をアップデートしてください。`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `${p.database} の更新に失敗しました：${p.error}。${p.backup ? `更新前のバックアップは ${p.backup} に保存されています。` : "バックアップを作成できませんでした。"}データは変更されていません。次回の起動時に再試行します。`
    );
  }
};
