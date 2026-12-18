/** Notice texts in Japanese (display catalog). */

import { displayInline } from "../../../skills/skill-hook-display.js";
import {
  checkpointParts,
  compactedCount,
  consentParts,
  discardParts,
  migrationFailedParts,
  newerDatabaseParts,
  portBusyParts,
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
  sessionRequestParts
} from "./notice-catalog-types.js";
import { renderStepPhrase } from "./step-phrases.js";

const START_FAILED: StartFailedTitles = {
  stream: "メッセージを開始できませんでした",
  queued_message: "キュー内のメッセージを開始できませんでした",
  session_message: "別のセッションからのメッセージを開始できませんでした",
  side_task: "提案されたタスクを開始できませんでした",
  brief: "デザインの依頼はまだ送信されていません",
  brief_files: "デザインの依頼に添付されなかったもの"
};

export const NOTICES_JA: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) => `フックを実行できませんでした。そのチェックは行われていません\n${hooks}`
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
      ({ reason }) =>
        `プロジェクトのフックが実行中に送信されたメッセージをブロックしました：${reason}`
    ) ?? "プロジェクトのフックが実行中に送信されたメッセージをブロックしました。",
  hook_message: (a) =>
    withTexts(a, ["message"], ({ message }) => `プロジェクトのフック：${message}`),
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "質問で表示した後にパッケージが変更されました"
        : p.reason === "unpinnable"
          ? `Mokun はパッケージを固定できませんでした（${p.detail}）`
          : `Mokun はパッケージをコピーできませんでした（${p.detail}）`;
    return `スキル「${displayInline(p.skill, 120)}」：フックはオフのままです：${displayInline(why, 400)}。何も承認されていません。次にスキルが有効になったときに Mokun が再度確認します。`;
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
      return `${lead}。Mokun は ${p.seconds} 秒後に再試行します（${p.attempt}/${p.limit} 回目）。`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `プロバイダは次のリクエストまで ${p.seconds} 秒の待機を求めていますが、Mokun が待つのは最大 ${p.maxSeconds} 秒です。`;
    }
    if (p.variant === "retrying") return `Mokun はこのターンを再試行しています（${p.code}）。`;
    return p.code === undefined
      ? "Mokun は完了した回答を取り下げ、このターンを再試行しています。"
      : `Mokun は完了した回答を取り下げ（${p.code}）、このターンを再試行しています。`;
  },
  resuming: () => "↻ タスクを再開しています…",
  run_interrupted: () =>
    "⚠ 前回のセッションは中断されました（プロセスのクラッシュまたは強制終了）。直前の回答の一部が欠けている可能性があります。",
  compaction_no_history: () =>
    "圧縮できるセッション履歴はまだありません。会話を続けてから、もう一度 /compact を実行してください。",
  compaction_busy: () =>
    "ターンの実行中は圧縮できません。停止するか完了を待ってから /compact を実行してください。",
  compaction_done: (a) =>
    a.compacted === true
      ? "コンテキストを圧縮しました。古いターンはコンテキストの要約にまとめられました。直近のターンは保持されています。以前の正確な内容が必要な場合はファイルを読み直してください。"
      : "圧縮するものはありません。直近の保持範囲を超える古いコンテキストが十分にありません。",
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
          completed: "実行は完了しました",
          blocked: "実行はブロックされました",
          failed: "実行は失敗しました",
          cancelled: "実行は停止されました",
          ended: "実行は終了しました"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `「${displayInline(p.chat, 120)}」`;
    return `${chat}はリクエストに返信しませんでした：${how}。`;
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
    return `${chat}はリクエストで止まっています：${what}への回答を待っています。`;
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
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      `⏪ チェックポイントを復元しました：${p.runs} 回の実行で ${p.filesChanged} 件のファイル変更を元に戻しました` +
      (p.rewound ? "、会話を巻き戻しました" : "") +
      (p.files !== undefined ? `。⚠️ 復元できなかったもの：${p.files}` : "。") +
      (p.shellRan
        ? " ⚠️ 元に戻した実行ではシェルコマンドも実行されました。それらによるファイル変更は元に戻されていません。"
        : "")
    );
  },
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
      `MCP サーバ ${p.server}：ポート ${p.port} が使用中のため、サインインには別のポートを使います。サーバがリダイレクト URI を 1 つしか受け付けない場合は、ポート ${p.port} を使っているアプリを閉じるか、callbackPort を変更してください。`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `コネクタ ${p.server} は、システムのセキュアストレージを使用できなかったため、保存済みのサインインを利用できませんでした。保存済みのサインインはそのまま残っています。この状態が続く場合は、コネクタのページからサインインし直してください。`
        : `コネクタ ${p.server} は再度のサインインが必要です。ブラウザは開いていません。コネクタのページからサインインしてください。`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} が破損していたため、${p.movedTo} へ移動しました（変更せずに保管しています）。${p.recovered ? "読み取れた内容は新しいファイルに復元しました。" : "新しい空のファイルを作成しました。"}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} は新しい Mokun のもの（スキーマ ${p.found}、このバージョンは ${p.supported} まで対応）です。読み取り専用で開き、変更しません。完全に使うには Mokun を更新してください。`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `${p.database} の更新に失敗しました：${p.error}。${p.backup ? `更新前のコピーは ${p.backup} にあります。` : "コピーを作成できませんでした。"}データは変更されていません。次回の起動時に Mokun が再試行します。`
    );
  }
};
