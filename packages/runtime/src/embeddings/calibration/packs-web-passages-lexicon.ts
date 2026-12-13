/**
 * Invented vocabulary and sentence frames per language for the web-passage pack
 * (`packs-web-passages.ts`). Entities and attributes are fictional; the first
 * twelve entities and the first eight attributes serve the tune split, the rest
 * the held-out split, so no held-out page shares a name or a goal term with tune.
 */

export type PassageLang = "en" | "de" | "fr" | "es" | "ja" | "zh" | "ar";

export interface PassageLexicon {
  /** Whether sentences are joined with a space (false for scripts written without spaces). */
  spaced: boolean;
  nouns: string[];
  /** 24 entities: 0-11 tune, 12-23 held-out. */
  entities: string[];
  /** 16 attributes: 0-7 tune, 8-15 held-out. */
  attributes: string[];
  /** Sentences with no entity or attribute. */
  neutral: string[];
  /** Sentences that name an entity but state no attribute. */
  aboutEntity: string[];
  /** Sentences that name an attribute but no entity. */
  aboutAttribute: string[];
  /** A pointer that names both goal terms and states no value. */
  mention: string;
  /** The answer sentence. */
  fact: string;
  /** Goal phrasings: keywords, a question. */
  goalKeywords: string;
  goalQuestion: string;
  /** Section heading of a report page and a generic FAQ question. */
  heading: string;
  question: string;
}

export const LEXICONS: Record<PassageLang, PassageLexicon> = {
  en: {
    spaced: true,
    nouns: [
      "schedule",
      "budget",
      "maintenance plan",
      "safety review",
      "visitor survey",
      "supply contract",
      "staff roster",
      "inspection report",
      "grant proposal",
      "access policy",
      "annual audit",
      "training course"
    ],
    entities: [
      "Marrow Pier",
      "Quillbach Depot",
      "Tessin Annex",
      "Aldergate Hall",
      "Norrvik Mill",
      "Sablon Quay",
      "Hollerbrunn Depot",
      "Pellwick Yard",
      "Draymouth Dock",
      "Vennstedt Plant",
      "Corriveau Lab",
      "Ashby Station",
      "Fenwick Lock",
      "Larkspur Annex",
      "Orrin Bridge",
      "Thistle Library",
      "Wexcombe Hall",
      "Yarrowby Depot",
      "Brindle Quay",
      "Kestrel Works",
      "Mossgate Clinic",
      "Pennant Lodge",
      "Rushmere Hall",
      "Sandrift Mill"
    ],
    attributes: [
      "opening hours",
      "load limit",
      "annual budget",
      "staff count",
      "floor area",
      "entry fee",
      "service interval",
      "water capacity",
      "parking spaces",
      "noise limit",
      "renovation year",
      "power rating",
      "storage volume",
      "booking deadline",
      "response time",
      "inspection date"
    ],
    neutral: [
      "The {noun} was circulated to all departments before the quarterly meeting and revised twice after comments from the regional office.",
      "Several members asked for a clearer {noun}, noting that earlier drafts left too many details to local discretion.",
      "A summary of the {noun} is attached as an appendix, together with the minutes of the working group.",
      "Earlier editions of the {noun} remain in the archive and may differ from the current wording."
    ],
    aboutEntity: [
      "The {entity} came up repeatedly in the discussion of the {noun}, mostly in connection with planned works.",
      "Visitors to the {entity} are reminded that the {noun} applies to all contractors."
    ],
    aboutAttribute: [
      "The {attribute} is reviewed every few years and published with the {noun}.",
      "Questions about the {attribute} should be sent to the regional office."
    ],
    mention: "For the {attribute} of the {entity}, see the section further below.",
    fact: "For the {entity}, the {attribute} is {value}.",
    goalKeywords: "{attribute} {entity}",
    goalQuestion: "What is the {attribute} of the {entity}?",
    heading: "Section on the {noun}",
    question: "Where can I find the {noun}?"
  },
  de: {
    spaced: true,
    nouns: [
      "Fahrplan",
      "Haushaltsplan",
      "Wartungskonzept",
      "Sicherheitsprüfung",
      "Besucherbefragung",
      "Liefervertrag",
      "Dienstplan",
      "Prüfbericht",
      "Förderantrag",
      "Zugangsregelung",
      "Jahresabschluss",
      "Schulungsprogramm"
    ],
    entities: [
      "Hafenmole Marrow",
      "Depot Quillbach",
      "Anbau Tessin",
      "Halle Aldergate",
      "Mühle Norrvik",
      "Kai Sablon",
      "Lager Hollerbrunn",
      "Werft Pellwick",
      "Dock Draymouth",
      "Werk Vennstedt",
      "Labor Corriveau",
      "Bahnhof Ashby",
      "Schleuse Fenwick",
      "Anbau Larkspur",
      "Brücke Orrin",
      "Bibliothek Thistle",
      "Halle Wexcombe",
      "Depot Yarrowby",
      "Kai Brindle",
      "Werkstatt Kestrel",
      "Klinik Mossgate",
      "Haus Pennant",
      "Halle Rushmere",
      "Mühle Sandrift"
    ],
    attributes: [
      "Öffnungszeiten",
      "Tragfähigkeit",
      "Jahresbudget",
      "Mitarbeiterzahl",
      "Nutzfläche",
      "Eintrittspreis",
      "Wartungsintervall",
      "Fassungsvermögen",
      "Stellplätze",
      "Lärmgrenze",
      "Sanierungsjahr",
      "Nennleistung",
      "Lagervolumen",
      "Anmeldefrist",
      "Reaktionszeit",
      "Prüftermin"
    ],
    neutral: [
      "Zum Thema {noun} wurde vor der Quartalssitzung ein Papier an alle Abteilungen verteilt und nach Anmerkungen des Regionalbüros zweimal überarbeitet.",
      "Mehrere Mitglieder baten um mehr Klarheit beim Thema {noun}, da frühere Entwürfe zu viele Einzelheiten dem Ermessen vor Ort überließen.",
      "Eine Zusammenfassung zum Thema {noun} liegt als Anhang bei, zusammen mit dem Protokoll der Arbeitsgruppe.",
      "Frühere Fassungen zum Thema {noun} bleiben im Archiv verfügbar und können vom aktuellen Wortlaut abweichen."
    ],
    aboutEntity: [
      "{entity} wurde in der Diskussion über das Thema {noun} mehrfach erwähnt, meist im Zusammenhang mit geplanten Arbeiten.",
      "Besucher von {entity} werden daran erinnert, dass die Regeln zum Thema {noun} für alle Auftragnehmer gelten."
    ],
    aboutAttribute: [
      "Die Angabe {attribute} wird alle paar Jahre überprüft und zusammen mit dem Thema {noun} veröffentlicht.",
      "Fragen zur Angabe {attribute} richten Sie bitte an das Regionalbüro."
    ],
    mention: "Zur Angabe {attribute} bei {entity} siehe den Abschnitt weiter unten.",
    fact: "Für {entity} gilt: Die Angabe {attribute} lautet {value}.",
    goalKeywords: "{attribute} {entity}",
    goalQuestion: "Wie lautet die Angabe {attribute} bei {entity}?",
    heading: "Abschnitt zum Thema {noun}",
    question: "Wo finde ich Informationen zum Thema {noun}?"
  },
  fr: {
    spaced: true,
    nouns: [
      "calendrier",
      "budget",
      "plan d'entretien",
      "examen de sécurité",
      "enquête auprès des visiteurs",
      "contrat de fourniture",
      "tableau de service",
      "rapport d'inspection",
      "demande de subvention",
      "règle d'accès",
      "audit annuel",
      "cycle de formation"
    ],
    entities: [
      "Jetée Marrow",
      "Dépôt Quillbach",
      "Annexe Tessin",
      "Halle Aldergate",
      "Moulin Norrvik",
      "Quai Sablon",
      "Entrepôt Hollerbrunn",
      "Chantier Pellwick",
      "Bassin Draymouth",
      "Usine Vennstedt",
      "Laboratoire Corriveau",
      "Gare Ashby",
      "Écluse Fenwick",
      "Annexe Larkspur",
      "Pont Orrin",
      "Bibliothèque Thistle",
      "Halle Wexcombe",
      "Dépôt Yarrowby",
      "Quai Brindle",
      "Atelier Kestrel",
      "Clinique Mossgate",
      "Pavillon Pennant",
      "Halle Rushmere",
      "Moulin Sandrift"
    ],
    attributes: [
      "horaires d'ouverture",
      "charge maximale",
      "budget annuel",
      "effectif",
      "surface au sol",
      "tarif d'entrée",
      "intervalle d'entretien",
      "capacité en eau",
      "places de stationnement",
      "seuil de bruit",
      "année de rénovation",
      "puissance nominale",
      "volume de stockage",
      "date limite de réservation",
      "délai de réponse",
      "date d'inspection"
    ],
    neutral: [
      "Concernant le {noun}, un document a été diffusé à tous les services avant la réunion trimestrielle et révisé deux fois après les remarques du bureau régional.",
      "Plusieurs membres ont demandé plus de clarté sur le {noun}, les versions précédentes laissant trop de détails à la discrétion locale.",
      "Une synthèse relative au {noun} est jointe en annexe, avec le compte rendu du groupe de travail.",
      "Les éditions antérieures concernant le {noun} restent consultables aux archives et peuvent différer de la formulation actuelle."
    ],
    aboutEntity: [
      "{entity} est revenu à plusieurs reprises dans la discussion sur le {noun}, surtout à propos de travaux prévus.",
      "Les visiteurs de {entity} sont informés que les règles du {noun} s'appliquent à tous les prestataires."
    ],
    aboutAttribute: [
      "La rubrique « {attribute} » est revue tous les quelques ans et publiée avec le {noun}.",
      "Toute question sur la rubrique « {attribute} » est à adresser au bureau régional."
    ],
    mention: "Pour la rubrique « {attribute} » de {entity}, voir la section plus bas.",
    fact: "Pour {entity}, la rubrique « {attribute} » indique : {value}.",
    goalKeywords: "{attribute} {entity}",
    goalQuestion: "Que dit la rubrique « {attribute} » pour {entity} ?",
    heading: "Section consacrée au {noun}",
    question: "Où trouver le {noun} ?"
  },
  es: {
    spaced: true,
    nouns: [
      "calendario",
      "presupuesto",
      "plan de mantenimiento",
      "revisión de seguridad",
      "encuesta a visitantes",
      "contrato de suministro",
      "cuadro de turnos",
      "informe de inspección",
      "solicitud de subvención",
      "norma de acceso",
      "auditoría anual",
      "curso de formación"
    ],
    entities: [
      "Muelle Marrow",
      "Depósito Quillbach",
      "Anexo Tessin",
      "Sala Aldergate",
      "Molino Norrvik",
      "Dársena Sablon",
      "Almacén Hollerbrunn",
      "Astillero Pellwick",
      "Dique Draymouth",
      "Planta Vennstedt",
      "Laboratorio Corriveau",
      "Estación Ashby",
      "Esclusa Fenwick",
      "Anexo Larkspur",
      "Puente Orrin",
      "Biblioteca Thistle",
      "Sala Wexcombe",
      "Depósito Yarrowby",
      "Dársena Brindle",
      "Taller Kestrel",
      "Clínica Mossgate",
      "Albergue Pennant",
      "Sala Rushmere",
      "Molino Sandrift"
    ],
    attributes: [
      "horario de apertura",
      "carga máxima",
      "presupuesto anual",
      "plantilla",
      "superficie útil",
      "precio de entrada",
      "intervalo de revisión",
      "capacidad de agua",
      "plazas de aparcamiento",
      "límite de ruido",
      "año de reforma",
      "potencia nominal",
      "volumen de almacenaje",
      "fecha límite de reserva",
      "tiempo de respuesta",
      "fecha de inspección"
    ],
    neutral: [
      "Sobre el {noun}, se distribuyó un documento a todos los departamentos antes de la reunión trimestral y se revisó dos veces tras los comentarios de la oficina regional.",
      "Varios miembros pidieron más claridad sobre el {noun}, pues los borradores anteriores dejaban demasiados detalles a criterio local.",
      "Se adjunta como anexo un resumen sobre el {noun}, junto con el acta del grupo de trabajo.",
      "Las ediciones anteriores sobre el {noun} siguen en el archivo y pueden diferir de la redacción actual."
    ],
    aboutEntity: [
      "{entity} salió varias veces en el debate sobre el {noun}, sobre todo por las obras previstas.",
      "Se recuerda a los visitantes de {entity} que las normas del {noun} se aplican a todos los contratistas."
    ],
    aboutAttribute: [
      "El apartado «{attribute}» se revisa cada pocos años y se publica con el {noun}.",
      "Las consultas sobre el apartado «{attribute}» deben enviarse a la oficina regional."
    ],
    mention: "Para el apartado «{attribute}» de {entity}, véase la sección siguiente.",
    fact: "Para {entity}, el apartado «{attribute}» indica: {value}.",
    goalKeywords: "{attribute} {entity}",
    goalQuestion: "¿Qué indica el apartado «{attribute}» para {entity}?",
    heading: "Sección dedicada al {noun}",
    question: "¿Dónde encuentro el {noun}?"
  },
  ja: {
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
  },
  zh: {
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
  },
  ar: {
    spaced: true,
    nouns: [
      "جدول التشغيل",
      "خطة الميزانية",
      "خطة الصيانة",
      "مراجعة السلامة",
      "استطلاع الزوار",
      "عقد التوريد",
      "جدول المناوبات",
      "تقرير الفحص",
      "طلب المنحة",
      "سياسة الدخول",
      "التدقيق السنوي",
      "الدورة التدريبية"
    ],
    entities: [
      "رصيف مارو",
      "مستودع كويلباخ",
      "ملحق تيسين",
      "قاعة ألدرغيت",
      "مطحنة نورفيك",
      "ميناء سابلون",
      "مخزن هولربرون",
      "ورشة بيلويك",
      "حوض دريماوث",
      "مصنع فينشتيدت",
      "مختبر كوريفو",
      "محطة أشبي",
      "هويس فينويك",
      "ملحق لاركسبر",
      "جسر أورين",
      "مكتبة ثيسل",
      "قاعة ويكسكوم",
      "مستودع ياروبي",
      "رصيف بريندل",
      "مشغل كستريل",
      "عيادة موسغيت",
      "نزل بينانت",
      "قاعة راشمير",
      "مطحنة ساندريفت"
    ],
    attributes: [
      "ساعات العمل",
      "الحمولة القصوى",
      "الميزانية السنوية",
      "عدد الموظفين",
      "المساحة الكلية",
      "رسوم الدخول",
      "فترة الصيانة",
      "سعة المياه",
      "مواقف السيارات",
      "حد الضجيج",
      "سنة التجديد",
      "القدرة الاسمية",
      "حجم التخزين",
      "موعد الحجز النهائي",
      "زمن الاستجابة",
      "تاريخ الفحص"
    ],
    neutral: [
      "تم توزيع {noun} على جميع الإدارات قبل الاجتماع الفصلي وجرت مراجعته مرتين بعد ملاحظات المكتب الإقليمي.",
      "طلب عدة أعضاء مزيدًا من الوضوح في {noun} لأن المسودات السابقة تركت تفاصيل كثيرة للتقدير المحلي.",
      "مرفق ملخص عن {noun} مع محضر مجموعة العمل.",
      "تبقى الإصدارات السابقة من {noun} في الأرشيف وقد تختلف عن الصياغة الحالية."
    ],
    aboutEntity: [
      "ذُكر {entity} مرارًا أثناء مناقشة {noun}، غالبًا فيما يتعلق بالأعمال المخططة.",
      "نذكّر زوار {entity} بأن {noun} ينطبق على جميع المتعاقدين."
    ],
    aboutAttribute: [
      "تُراجع {attribute} كل بضع سنوات وتُنشر مع {noun}.",
      "يُرجى إرسال الأسئلة حول {attribute} إلى المكتب الإقليمي."
    ],
    mention: "للاطلاع على {attribute} الخاصة بـ{entity} راجع القسم أدناه.",
    fact: "بالنسبة إلى {entity}، فإن {attribute} هي {value}.",
    goalKeywords: "{attribute} {entity}",
    goalQuestion: "ما هي {attribute} الخاصة بـ{entity}؟",
    heading: "قسم حول {noun}",
    question: "أين أجد {noun}؟"
  }
};
