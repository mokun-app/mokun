/** Outcome prose in Japanese (display catalog). */

import type { OutcomeProseTable } from "./outcome-prose-en.js";

export const OUTCOME_PROSE_JA: OutcomeProseTable = {
  "outcome.results": (a) => `結果 ${a.count} 件`,
  "outcome.matches": (a) => `一致 ${a.count} 件`,
  "outcome.files": (a) => `ファイル ${a.count} 件`,
  "outcome.entries": (a) => `項目 ${a.count} 件`,
  "outcome.errors": (a) => `エラー ${a.count} 件`,
  "outcome.warnings": (a) => `警告 ${a.count} 件`,
  "outcome.findings": (a) => `検出 ${a.count} 件`,
  "outcome.records": (a) => `レコード ${a.count} 件`,
  "outcome.pages": (a) => `${a.count} ページ`,
  "outcome.checks_passed": "{total} 件中 {passed} 件合格",
  "outcome.checks_all_passed": "{total} 件すべて合格",
  "outcome.test_files_broken": (a) => `${a.count} 件のテストファイルを実行できませんでした`,
  "outcome.tests_failed": (a) => `${a.count} 件のテストが失敗`,
  "outcome.tests_failed_of": (a) => `${a.total} 件中 ${a.count} 件のテストが失敗`,
  "outcome.tests_passed_of": (a) => `${a.total} 件中 ${a.count} 件のテストが合格`,
  "outcome.tests_passed_skipped": (a) => `${a.count} 件のテストが合格、${a.skipped} 件スキップ`,
  "outcome.not_run": "未実行",
  "outcome.exit_code": "終了コード {code}",
  "outcome.stopped_by_user": "手動で停止"
};
