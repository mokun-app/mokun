import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "zh-Hans". */
export const AGENT_GRANT_TEXT_ZH_HANS: AgentGrantWords = {
  none: "没有任何权限时，自动化会在每次操作前询问。",
  frame: "无需询问你，这个自动化可以{clauses}。其他操作都会先询问。",
  separator: "、",
  lastSeparator: "和",
  readAny: "读取任何文件",
  readIn: "读取 {names} 中的文件",
  editAny: "修改任何文件",
  editIn: "修改 {names} 中的文件",
  deleteAny: "删除任何文件",
  deleteIn: "删除 {names} 中的文件",
  searchWeb: "搜索网页",
  fetchAny: "打开任何网页",
  fetchFrom: "打开 {names} 的网页",
  browserAny: "在任何网站上使用浏览器",
  browserOn: "在 {names} 上使用浏览器",
  shellAny: "运行任何命令",
  shellRun: "运行 {names}",
  useServers: "使用 {names}",
  useOther: "使用其他工具",
  kindRead: "读取文件",
  kindEdit: "修改文件",
  kindDelete: "删除文件",
  kindSearch: "搜索网页",
  kindFetch: "打开网页",
  kindBrowser: "使用浏览器",
  kindShell: "运行命令",
  kindServer: "使用 {names}",
  kindOther: "使用工具"
};
