/** Explore-chip prose in Japanese (display catalog). */

import type { ExploreProseTable } from "./explore-prose-en.js";

export const EXPLORE_PROSE_JA: ExploreProseTable = {
  "explore.read": (a) => `${a.count} 件のファイルを調査`,
  "explore.searches": (a) => `検索 ${a.count} 回`,
  "explore.edited": (a) => `${a.count} 件のファイルを編集`,
  "explore.commands": (a) => `コマンド ${a.count} 件`,
  "explore.history": (a) => `プロジェクト履歴 ${a.count} ステップ`,
  "explore.files": (a) => `${a.count} 件のファイル`,
  "explore.knowledge": (a) => `ナレッジ ${a.count} 件`,
  "explore.browser": (a) => `ブラウザ ${a.count} ステップ`,
  "explore.agents": (a) => `サブエージェント ${a.count} 件`,
  "explore.server": (a) => `${a.server}、${a.count} ステップ`,
  "explore.steps": (a) => `${a.count} ステップ`
};
