/** Harness blocks (stop lines, still-open note) in Japanese (display catalog). */

import type { StreamStopCause } from "../../harness-stop.js";
import {
  stopLines,
  stopText,
  withCount,
  withCounts,
  withStreamCause,
  type HarnessBlockCatalog
} from "./harness-block-catalog-types.js";

const AGAIN = "別の方法を試す場合は続けてください。";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "無効なツール呼び出し出力";
    case "repetitive_output":
      return "繰り返しの出力";
    case "forbidden_write_paths":
      return "ストリーム中の禁止された書き込みパス";
    case "fabricated_tool_results":
      return "捏造されたツール結果";
    case "tool_call_json":
      return "無効なツール呼び出し JSON";
    case "context_window_full":
      return "返答の余地がないコンテキストウインドウ";
    case "provider_transport":
      return "プロバイダとの接続の中断";
    case "provider_rate_limit":
      return "プロバイダのレート制限";
    case "provider_rejection":
      return "プロバイダによるリクエストの拒否";
    case "cutoff_calls":
      return `途中で切れた ${c.tool} 呼び出し`;
    case "truncated_writes":
      return c.path ? `${c.path} への途中で切れた書き込み` : "対象ファイルへの途中で切れた書き込み";
  }
}

export const HARNESS_BLOCKS_JA: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) =>
          `${n} 回試行しても検証が失敗したままです。完了とはしていません。さらに修正が必要な場合は、次のメッセージで続けてください。`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) => `${n} 回の再試行後もファイルが不完全なため、Mokun は完了とせずに停止しました。`
      ),
    project_hook: () => "プロジェクトのフックが続行をブロックしたため、Mokun は停止しました。",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `ターン数の上限（${n}）に達しました。\n\n作業は一時停止しているだけで、失敗ではありません。次のモデル呼び出しの前に、きれいに停止しました。\n続けるよう依頼してください。プロジェクトの現在の状態から再開し、次のステップに必要なファイルだけを読み直して進めます。`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) => `${cause(c)}が繰り返し発生し、回復できなかったため Mokun は停止しました。`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `${stopText(a, "tool") ?? "同じツール呼び出し"} に対する回復の試行を ${n} 回繰り返したため、Mokun は一時停止しました。${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) => `推論とツールのサイクルを ${n} 回繰り返したため、Mokun は一時停止しました。${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `空の応答が ${n} 回続いたため、Mokun は一時停止しました。もう一度試す場合は続けてください。`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `${n} 件のツールバッチが安全性または範囲のチェックで拒否されたため、Mokun は一時停止しました。${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `ツールバッチが ${failures} 回連続で失敗し、回復を ${attempts} 回試みたため、Mokun は一時停止しました。${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `ツール ${tools} を利用可能な状態に戻せなかったため（更新の上限に達しました）、Mokun は一時停止しました。現在利用できるツールで再試行する場合は続けてください。`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "回答は出力上限で途切れました。残りが必要な場合は、Mokun に続けるよう依頼してください。"
      : `実行をキャンセルしました。実行中のシェルコマンド ${n.count} 件を停止しました。`,
  openWork: {
    heading: "この回答の後も未完了",
    more: (n) => `…ほか ${n} 件`,
    status: {
      pending: "未着手",
      in_progress: "進行中",
      completed: "完了",
      cancelled: "キャンセル",
      unverified: "未確認"
    }
  }
};
