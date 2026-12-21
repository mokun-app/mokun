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

const AGAIN = "別の方法を試す場合は、そのまま続けてください。";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "不正なツール呼び出し出力";
    case "repetitive_output":
      return "同じ内容の繰り返し出力";
    case "forbidden_write_paths":
      return "許可されていないパスへの書き込み";
    case "fabricated_tool_results":
      return "モデルによるツール結果の捏造";
    case "tool_call_json":
      return "不正なツール呼び出し JSON";
    case "context_window_full":
      return "コンテキストウインドウの容量不足";
    case "provider_transport":
      return "プロバイダとの接続中断";
    case "provider_rate_limit":
      return "プロバイダのレート制限";
    case "provider_rejection":
      return "プロバイダによるリクエスト拒否";
    case "cutoff_calls":
      return `${c.tool} 呼び出しの途中切断`;
    case "truncated_writes":
      return c.path ? `${c.path} への書き込みの途中切断` : "対象ファイルへの書き込みの途中切断";
  }
}

export const HARNESS_BLOCKS_JA: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) =>
          `${n} 回試行しましたが検証に通らなかったため、完了にはしていません。さらに修正が必要な場合は、次のメッセージで続けてください。`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) => `${n} 回再試行しましたがファイルが完成しなかったため、完了にはせず停止しました。`
      ),
    project_hook: () => "プロジェクトのフックによって続行がブロックされたため、停止しました。",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `ターン数の上限（${n}）に達しました。\n\n作業は一時停止しているだけで、失敗ではありません。次のモデル呼び出しの前に安全に停止しています。\n続けて指示をいただければ、現在のプロジェクト状態から再開し、次のステップに必要なファイルだけを読み直して作業を進めます。`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) => `${cause(c)}が繰り返し発生し、自動回復できなかったため停止しました。`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `${stopText(a, "tool") ?? "同じツール呼び出し"} の回復を ${n} 回試みましたが解消しなかったため、一時停止しました。${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) => `推論とツール実行のループが ${n} 回繰り返されたため、一時停止しました。${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `空の応答が ${n} 回続いたため、一時停止しました。もう一度試す場合は、そのまま続けてください。`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `安全性または範囲のチェックによりツール実行が ${n} 回拒否されたため、一時停止しました。${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `ツール実行が ${failures} 回連続で失敗し、回復を ${attempts} 回試みましたが解消しなかったため、一時停止しました。${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `ツール ${tools} を利用可能な状態に戻せなかったため（更新上限に到達）、一時停止しました。現在利用できるツールで再試行する場合は、そのまま続けてください。`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "出力上限に達したため、回答が途中で切れています。続きが必要な場合は、続けるよう指示してください。"
      : `実行をキャンセルしました。実行中のシェルコマンド ${n.count} 件を停止しました。`,
  openWork: {
    heading: "残っている作業",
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
