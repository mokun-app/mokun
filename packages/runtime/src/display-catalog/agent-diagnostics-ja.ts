import type { AgentDiagnosticWords } from "./agent-diagnostic-text-types.js";

/** Diagnostic sentences and row status labels in the catalog language "ja". */
export const AGENT_DIAGNOSTIC_TEXT_JA: AgentDiagnosticWords = {
  problems: {
    needs_trust: {
      text: "このオートメーションはまだ信頼されていません。内容を確認して信頼すると、実行できるようになります。",
      short: "先に {host} でオートメーションを開いて信頼してください。"
    },
    model_no_endpoint: {
      text: "モデル {subject} のサーバアドレスが設定されていません。",
      short: "モデルに接続できません。"
    },
    model_unreachable: {
      text: "モデル {subject} に接続できません。",
      short: "モデルに接続できません。"
    },
    mcp_not_connected: {
      text: "{subject} は接続されていません。",
      short: "オートメーションに必要な接続が確立されていません。"
    },
    script_not_granted: {
      text: "コマンド {subject} は無人実行で許可されていません。",
      short: "このコマンドは無人実行では許可されていません。{host} で許可してください。"
    },
    folder_missing: {
      text: "フォルダ {subject} が存在しません。",
      short: "オートメーションが監視しているフォルダが見つからないか、読み取れません。"
    },
    folder_unreadable: {
      text: "Mokun はフォルダ {subject} を読み取れません。",
      short: "オートメーションが監視しているフォルダが見つからないか、読み取れません。"
    },
    agent_busy: { text: "前回の実行がまだ続いています。" },
    lane_busy: { text: "別の実行が同じモデルを使用中です。" },
    queue_removed: { text: "キューに入っていたこの実行は、開始前に削除されました。" },
    check_failed_again: {
      text: "チェック {subject} は、この実行の後に再び失敗しました。",
      short: "この実行の後に、チェックが再び失敗しました。"
    },
    missed: { text: "予定の時刻に Mokun が起動していませんでした。" },
    start_failed: { text: "実行を開始できませんでした。" }
  },
  unknown: "現在、このオートメーションを開始できません。",
  skippedMissed: "スキップ：予定の時刻に Mokun が起動していませんでした。",
  skippedBusy: "スキップ：前回の実行がまだ続いていました。",
  missedBecause: "未実行：{cause}",
  deliveryFailed: "回答をファイルとして保存できませんでした：{detail}",
  deliveryFailedShort: "回答をファイルとして保存できませんでした。",
  status: {
    waiting: "応答待ち",
    needs_trust: "信頼が必要",
    failed: "失敗",
    paused: "一時停止中",
    needs_fix: "要修正",
    running: "実行中",
    completed: "完了",
    cancelled: "終了",
    idle: "未実行"
  }
};
