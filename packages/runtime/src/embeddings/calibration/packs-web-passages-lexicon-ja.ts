/** Invented Japanese vocabulary and sentence frames of the web-passage pack. */

import type { PassageLexicon } from "./packs-web-passages-lexicon.js";

export const LEXICON_JA: PassageLexicon = {
  spaced: false,
  nouns: [
    "運行計画",
    "予算案",
    "保守計画",
    "安全点検",
    "来訪者調査",
    "供給契約",
    "勤務表",
    "検査報告",
    "助成申請",
    "入場規則",
    "年次監査",
    "研修講座"
  ],
  entities: [
    "マロウ桟橋",
    "クイルバッハ車庫",
    "ティッセン別館",
    "オルダーゲート会館",
    "ノルヴィク製粉所",
    "サブロン埠頭",
    "ホラーブルン倉庫",
    "ペルウィック造船所",
    "ドレイマス港",
    "ヴェンシュテット工場",
    "コリヴォー研究所",
    "アッシュビー駅",
    "フェンウィック水門",
    "ラークスパー別館",
    "オリン橋",
    "シスル図書館",
    "ウェクスコム会館",
    "ヤロウビー車庫",
    "ブリンドル埠頭",
    "ケストレル工房",
    "モスゲート診療所",
    "ペナント山荘",
    "ラッシュミア会館",
    "サンドリフト製粉所"
  ],
  attributes: [
    "開館時間",
    "耐荷重",
    "年間予算",
    "職員数",
    "床面積",
    "入場料",
    "点検間隔",
    "貯水容量",
    "駐車台数",
    "騒音基準",
    "改修年",
    "定格出力",
    "保管容量",
    "予約締切",
    "応答時間",
    "検査日"
  ],
  neutral: [
    "{noun}は四半期会議の前に全部門へ配布され、地域事務所の意見を受けて二度改訂されました。",
    "複数の委員が{noun}をもっと明確にするよう求めました。以前の草案は多くの細部を現場の判断に任せていたためです。",
    "{noun}の要約は、作業部会の議事録とともに付録として添付されています。",
    "{noun}の旧版は資料室に保管されており、現行の文言とは異なる場合があります。"
  ],
  aboutEntity: [
    "{entity}は{noun}の議論の中で何度も言及され、その多くは工事計画との関連でした。",
    "{entity}を訪れる方には、{noun}がすべての請負業者に適用されることをお知らせします。"
  ],
  aboutAttribute: [
    "{attribute}は数年ごとに見直され、{noun}とともに公表されます。",
    "{attribute}に関するご質問は地域事務所までお送りください。"
  ],
  mention: "{entity}の{attribute}については、下記の節を参照してください。",
  fact: "{entity}の{attribute}は{value}です。",
  goalKeywords: "{entity} {attribute}",
  goalQuestion: "{entity}の{attribute}はいくつですか。",
  heading: "{noun}に関する節",
  question: "{noun}はどこで確認できますか。"
};
