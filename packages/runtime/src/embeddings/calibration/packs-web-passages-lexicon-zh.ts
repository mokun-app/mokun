/** Invented Chinese vocabulary and sentence frames of the web-passage pack. */

import type { PassageLexicon } from "./packs-web-passages-lexicon.js";

export const LEXICON_ZH: PassageLexicon = {
  spaced: false,
  nouns: [
    "运行计划",
    "预算方案",
    "维护计划",
    "安全检查",
    "访客调查",
    "供应合同",
    "排班表",
    "检查报告",
    "资助申请",
    "入场规定",
    "年度审计",
    "培训课程"
  ],
  entities: [
    "马洛栈桥",
    "奎尔巴赫车库",
    "蒂辛别馆",
    "奥尔德盖特会堂",
    "诺尔维克磨坊",
    "萨布隆码头",
    "霍勒布伦仓库",
    "佩尔威克船厂",
    "德雷茅斯港",
    "文施泰特工厂",
    "科里沃实验室",
    "阿什比车站",
    "芬威克船闸",
    "拉克斯珀别馆",
    "奥林桥",
    "蓟街图书馆",
    "韦克斯科姆会堂",
    "亚罗比车库",
    "布林德尔码头",
    "茶隼工坊",
    "莫斯盖特诊所",
    "彭南特山庄",
    "拉什米尔会堂",
    "沙漂磨坊"
  ],
  attributes: [
    "开放时间",
    "承重上限",
    "年度预算",
    "员工人数",
    "占地面积",
    "门票价格",
    "检修间隔",
    "蓄水容量",
    "停车位数",
    "噪声限值",
    "翻新年份",
    "额定功率",
    "仓储容量",
    "预约截止日",
    "响应时间",
    "检查日期"
  ],
  neutral: [
    "关于{noun}的文件在季度会议前已分发给所有部门，并在区域办公室提出意见后修订了两次。",
    "几位成员要求把{noun}写得更清楚，因为早先的草案把太多细节留给了各地自行决定。",
    "关于{noun}的摘要作为附录随附，同时附有工作小组的会议纪要。",
    "{noun}的旧版本仍保存在档案室，其措辞可能与现行版本不同。"
  ],
  aboutEntity: [
    "{entity}在讨论{noun}时被多次提到，大多与计划中的施工有关。",
    "提醒前往{entity}的访客，{noun}适用于所有承包商。"
  ],
  aboutAttribute: [
    "{attribute}每隔几年复核一次，并随{noun}一并公布。",
    "有关{attribute}的问题请发送至区域办公室。"
  ],
  mention: "{entity}的{attribute}请参见下文相关章节。",
  fact: "{entity}的{attribute}为{value}。",
  goalKeywords: "{entity} {attribute}",
  goalQuestion: "{entity}的{attribute}是多少？",
  heading: "关于{noun}的章节",
  question: "{noun}在哪里可以找到？"
};
