import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "ja". */
export const AGENT_GRANT_TEXT_JA: AgentGrantWords = {
  none: "許可が設定されていない場合、オートメーションはすべての操作の前に確認します。",
  frame:
    "このオートメーションは、確認なしで次の操作を行えます：{clauses}。それ以外は実行前に確認します。",
  separator: "、",
  lastSeparator: "、",
  readAny: "すべてのファイルの読み取り",
  readIn: "{names} 内のファイルの読み取り",
  editAny: "すべてのファイルの変更",
  editIn: "{names} 内のファイルの変更",
  deleteAny: "すべてのファイルの削除",
  deleteIn: "{names} 内のファイルの削除",
  searchWeb: "Web 検索",
  fetchAny: "すべての Web ページの閲覧",
  fetchFrom: "{names} のページの閲覧",
  browserAny: "すべてのサイトでのブラウザ操作",
  browserOn: "{names} でのブラウザ操作",
  shellAny: "すべてのコマンドの実行",
  shellRun: "{names} の実行",
  useServers: "{names} の利用",
  useOther: "その他のツールの利用",
  kindRead: "ファイルの読み取り",
  kindEdit: "ファイルの編集",
  kindDelete: "ファイルの削除",
  kindSearch: "Web 検索",
  kindFetch: "Web ページの閲覧",
  kindBrowser: "ブラウザ操作",
  kindShell: "コマンドの実行",
  kindServer: "{names} の利用",
  kindOther: "ツールの利用"
};
