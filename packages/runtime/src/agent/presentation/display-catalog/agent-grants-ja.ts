import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "ja". */
export const AGENT_GRANT_TEXT_JA: AgentGrantWords = {
  none: "許可がない場合、オートメーションはすべての操作の前に確認します。",
  frame:
    "このオートメーションは、確認なしで次のことができます：{clauses}。それ以外は先に確認します。",
  separator: "、",
  lastSeparator: "、",
  readAny: "すべてのファイルの読み取り",
  readIn: "{names} 内のファイルの読み取り",
  editAny: "すべてのファイルの変更",
  editIn: "{names} 内のファイルの変更",
  deleteAny: "すべてのファイルの削除",
  deleteIn: "{names} 内のファイルの削除",
  searchWeb: "Web 検索",
  fetchAny: "すべての Web ページを開くこと",
  fetchFrom: "{names} のページを開くこと",
  browserAny: "すべてのサイトでのブラウザの使用",
  browserOn: "{names} でのブラウザの使用",
  shellAny: "すべてのコマンドの実行",
  shellRun: "{names} の実行",
  useServers: "{names} の利用",
  useOther: "その他のツールの利用",
  kindRead: "ファイルの読み取り",
  kindEdit: "ファイルの変更",
  kindDelete: "ファイルの削除",
  kindSearch: "Web 検索",
  kindFetch: "Web ページを開くこと",
  kindBrowser: "ブラウザの使用",
  kindShell: "コマンドの実行",
  kindServer: "{names} の利用",
  kindOther: "ツールの使用"
};
