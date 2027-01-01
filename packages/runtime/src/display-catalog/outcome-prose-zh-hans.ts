/** Outcome prose in Simplified Chinese (display catalog). */

import type { OutcomeProseTable } from "./outcome-prose-en.js";

export const OUTCOME_PROSE_ZH_HANS: OutcomeProseTable = {
  "outcome.results": (a) => `${a.count} 条结果`,
  "outcome.matches": (a) => `${a.count} 处匹配`,
  "outcome.files": (a) => `${a.count} 个文件`,
  "outcome.entries": (a) => `${a.count} 个条目`,
  "outcome.errors": (a) => `${a.count} 个错误`,
  "outcome.warnings": (a) => `${a.count} 条警告`,
  "outcome.findings": (a) => `${a.count} 项发现`,
  "outcome.records": (a) => `${a.count} 条记录`,
  "outcome.pages": (a) => `${a.count} 个页面`,
  "outcome.checks_passed": "{passed}/{total} 项通过",
  "outcome.checks_all_passed": "全部 {total} 项通过",
  "outcome.test_files_broken": (a) => `${a.count} 个测试文件无法运行`,
  "outcome.tests_failed": (a) => `${a.count} 项测试失败`,
  "outcome.tests_failed_of": (a) => `${a.total} 项测试中 ${a.count} 项失败`,
  "outcome.tests_passed_of": (a) => `${a.total} 项测试中 ${a.count} 项通过`,
  "outcome.tests_passed_skipped": (a) => `${a.count} 项测试通过，${a.skipped} 项跳过`,
  "outcome.not_run": "未运行",
  "outcome.exit_code": "退出码 {code}",
  "outcome.stopped_by_user": "已由你停止"
};
