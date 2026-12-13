/** Explore-chip prose in Simplified Chinese (display catalog). */

import type { ExploreProseTable } from "./explore-prose-en.js";

export const EXPLORE_PROSE_ZH_HANS: ExploreProseTable = {
  "explore.read": (a) => `已浏览 ${a.count} 个文件`,
  "explore.searches": (a) => `${a.count} 次搜索`,
  "explore.edited": (a) => `已编辑 ${a.count} 个文件`,
  "explore.commands": (a) => `${a.count} 条命令`,
  "explore.history": (a) => `项目历史记录 ${a.count} 步`,
  "explore.files": (a) => `${a.count} 个文件`,
  "explore.knowledge": (a) => `${a.count} 次知识检索`,
  "explore.browser": (a) => `${a.count} 个浏览器步骤`,
  "explore.server": (a) => `${a.server}，${a.count} 个步骤`,
  "explore.steps": (a) => `${a.count} 个步骤`
};
