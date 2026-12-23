import type { SectionCatalogs } from "../section.js";

const en = {
  category: {
    projectStructure: "Project structure",
    decision: "Decision",
    convention: "Convention",
    fact: "Fact",
    context: "Context",
    mistake: "Mistake",
    preference: "Preference"
  },
  categories: {
    decision: "Decisions",
    convention: "Conventions",
    fact: "Facts",
    preference: "Preferences",
    mistake: "Mistakes"
  },
  header: {
    howItWorks: "How memory works",
    infoRetrieval:
      "The agent saves facts, decisions, and conventions as it works. Before each message, the most relevant memories are retrieved (keyword + on-device semantic search) and added to the prompt — you don’t manage context manually.",
    infoSummaries:
      "Summary cards (e.g. “convention-summary”) are automatic compactions — Mokun merges related memories periodically to keep retrieval sharp.",
    maintenance: "Maintenance (this session)",
    retrieved: "Retrieved",
    written: "Written",
    merged: "Merged (compaction)",
    superseded: "Superseded",
    add: "Add memory",
    exportMarkdown: "Export as Markdown…",
    exportFailed: "Could not export memories",
    refresh: "Refresh",
    clearAll: "Clear all…",
    clearConfirmTitle: "Clear all memories?",
    clearConfirmMessage:
      "This removes every stored record for this project. The agent will start fresh.",
    clearConfirmButton: "Clear all"
  },
  filter: {
    categories: "Filter by category",
    showAll: "Show all memories",
    search: "Search memories",
    searchPlaceholder: "Search memories…",
    clearSearch: "Clear search"
  },
  view: {
    loadFailed: "Could not load memories",
    offTitle: "Memory is off in general chats",
    offText:
      "Turn on Use memory in general chats above to let Mokun remember across your general chats, or create a project — projects always have memory.",
    noResults: "No results",
    empty: "No memories yet",
    emptyHint:
      'The agent stores facts, decisions, and conventions here as it works. Ask it to "remember this" to get started.',
    listLabel: "Memories",
    showMore: "Show more"
  },
  row: {
    category: "Category",
    categoryLabel: "Memory category",
    saveFailed: "Could not save memory",
    topic: "Topic",
    content: "Content",
    tags: "Tags (comma-separated)",
    topicLabel: "Memory topic",
    contentLabel: "Memory content",
    tagsLabel: "Memory tags",
    tagsPlaceholder: "e.g. auth, frontend",
    cancel: "Cancel",
    save: "Save",
    confidenceHigh: "High confidence",
    confidenceMedium: "Medium confidence",
    confidenceLow: "Low confidence",
    summary: "Automatic summary",
    summaryHelp: "Auto-generated summary of merged memories",
    saved: "Saved {{when}}",
    outside: "From an outside source",
    outsideHelp: "The text comes from something Mokun read, such as a web page, not from you.",
    untitled: "Untitled memory",
    deleting: "Deleting",
    edit: "Edit memory {{name}}",
    editTitle: "Edit this memory",
    delete: "Delete memory {{name}}",
    deleteTitle: "Delete this memory",
    deleteConfirmTitle: "Delete this memory?",
    deleteConfirmMessage: "“{{topic}}” will be removed from the agent’s memory.",
    deleteConfirmButton: "Delete"
  }
} as const;

export const memory: SectionCatalogs<typeof en> = {
  en,
  de: {
    category: {
      projectStructure: "Projektstruktur",
      decision: "Entscheidung",
      convention: "Konvention",
      fact: "Fakt",
      context: "Kontext",
      mistake: "Fehler",
      preference: "Vorliebe"
    },
    categories: {
      decision: "Entscheidungen",
      convention: "Konventionen",
      fact: "Fakten",
      preference: "Vorlieben",
      mistake: "Fehler"
    },
    header: {
      howItWorks: "So funktionieren Erinnerungen",
      infoRetrieval:
        "Der Agent speichert beim Arbeiten Fakten, Entscheidungen und Konventionen. Vor jeder Nachricht werden die passendsten Erinnerungen abgerufen (Stichwort- und semantische Suche auf dem Gerät) und dem Prompt hinzugefügt – du musst den Kontext nicht selbst verwalten.",
      infoSummaries:
        "Zusammenfassungskarten (z. B. „convention-summary“) entstehen automatisch – Mokun führt verwandte Erinnerungen regelmäßig zusammen, damit der Abruf präzise bleibt.",
      maintenance: "Wartung (diese Sitzung)",
      retrieved: "Abgerufen",
      written: "Geschrieben",
      merged: "Zusammengeführt (Verdichtung)",
      superseded: "Ersetzt",
      add: "Erinnerung hinzufügen",
      exportMarkdown: "Als Markdown exportieren…",
      exportFailed: "Erinnerungen konnten nicht exportiert werden",
      refresh: "Aktualisieren",
      clearAll: "Alle löschen…",
      clearConfirmTitle: "Alle Erinnerungen löschen?",
      clearConfirmMessage:
        "Dadurch werden alle gespeicherten Einträge dieses Projekts entfernt. Der Agent beginnt neu.",
      clearConfirmButton: "Alle löschen"
    },
    filter: {
      categories: "Nach Kategorie filtern",
      showAll: "Alle Erinnerungen anzeigen",
      search: "Erinnerungen durchsuchen",
      searchPlaceholder: "Erinnerungen durchsuchen…",
      clearSearch: "Suche löschen"
    },
    view: {
      loadFailed: "Erinnerungen konnten nicht geladen werden",
      offTitle: "Erinnerungen sind in allgemeinen Chats aus",
      offText:
        "Aktiviere oben „Erinnerungen in allgemeinen Chats nutzen“, damit sich Mokun über deine allgemeinen Chats hinweg erinnert, oder lege ein Projekt an – Projekte haben immer Erinnerungen.",
      noResults: "Keine Ergebnisse",
      empty: "Noch keine Erinnerungen",
      emptyHint:
        "Der Agent legt hier beim Arbeiten Fakten, Entscheidungen und Konventionen ab. Sage ihm „Merke dir das“, um loszulegen.",
      listLabel: "Erinnerungen",
      showMore: "Mehr anzeigen"
    },
    row: {
      category: "Kategorie",
      categoryLabel: "Kategorie der Erinnerung",
      saveFailed: "Erinnerung konnte nicht gespeichert werden",
      topic: "Thema",
      content: "Inhalt",
      tags: "Tags (durch Kommas getrennt)",
      topicLabel: "Thema der Erinnerung",
      contentLabel: "Inhalt der Erinnerung",
      tagsLabel: "Tags der Erinnerung",
      tagsPlaceholder: "z. B. auth, frontend",
      cancel: "Abbrechen",
      save: "Speichern",
      confidenceHigh: "Hohe Verlässlichkeit",
      confidenceMedium: "Mittlere Verlässlichkeit",
      confidenceLow: "Geringe Verlässlichkeit",
      summary: "Automatische Zusammenfassung",
      summaryHelp: "Automatisch erstellte Zusammenfassung zusammengeführter Erinnerungen",
      saved: "Gespeichert {{when}}",
      outside: "Aus externer Quelle",
      outsideHelp:
        "Der Text stammt aus etwas, das Mokun gelesen hat, etwa einer Webseite, nicht von dir.",
      untitled: "Unbenannte Erinnerung",
      deleting: "Wird gelöscht",
      edit: "Erinnerung {{name}} bearbeiten",
      editTitle: "Diese Erinnerung bearbeiten",
      delete: "Erinnerung {{name}} löschen",
      deleteTitle: "Diese Erinnerung löschen",
      deleteConfirmTitle: "Diese Erinnerung löschen?",
      deleteConfirmMessage: "„{{topic}}“ wird aus den Erinnerungen des Agenten entfernt.",
      deleteConfirmButton: "Löschen"
    }
  },
  es: {
    category: {
      projectStructure: "Estructura del proyecto",
      decision: "Decisión",
      convention: "Convención",
      fact: "Hecho",
      context: "Contexto",
      mistake: "Error",
      preference: "Preferencia"
    },
    categories: {
      decision: "Decisiones",
      convention: "Convenciones",
      fact: "Hechos",
      preference: "Preferencias",
      mistake: "Errores"
    },
    header: {
      howItWorks: "Cómo funciona la memoria",
      infoRetrieval:
        "El agente guarda hechos, decisiones y convenciones mientras trabaja. Antes de cada mensaje se recuperan los recuerdos más relevantes (búsqueda por palabras clave y semántica en este equipo) y se añaden al prompt: no tienes que gestionar el contexto a mano.",
      infoSummaries:
        "Las tarjetas de resumen (p. ej., «convention-summary») son compactaciones automáticas: Mokun fusiona periódicamente recuerdos relacionados para que la recuperación siga siendo precisa.",
      maintenance: "Mantenimiento (esta sesión)",
      retrieved: "Recuperados",
      written: "Escritos",
      merged: "Combinados (compactación)",
      superseded: "Reemplazados",
      add: "Añadir recuerdo",
      exportMarkdown: "Exportar como Markdown…",
      exportFailed: "No se pudieron exportar los recuerdos",
      refresh: "Actualizar",
      clearAll: "Borrar todo…",
      clearConfirmTitle: "¿Borrar todos los recuerdos?",
      clearConfirmMessage:
        "Esto elimina todos los registros guardados de este proyecto. El agente empezará de cero.",
      clearConfirmButton: "Borrar todo"
    },
    filter: {
      categories: "Filtrar por categoría",
      showAll: "Mostrar todos los recuerdos",
      search: "Buscar recuerdos",
      searchPlaceholder: "Buscar recuerdos…",
      clearSearch: "Borrar búsqueda"
    },
    view: {
      loadFailed: "No se pudieron cargar los recuerdos",
      offTitle: "La memoria está desactivada en los chats generales",
      offText:
        "Activa «Usar memoria en los chats generales», arriba, para que Mokun recuerde entre tus chats generales, o crea un proyecto: los proyectos siempre tienen memoria.",
      noResults: "Sin resultados",
      empty: "Aún no hay recuerdos",
      emptyHint:
        "El agente guarda aquí hechos, decisiones y convenciones mientras trabaja. Pídele «recuerda esto» para empezar.",
      listLabel: "Recuerdos",
      showMore: "Mostrar más"
    },
    row: {
      category: "Categoría",
      categoryLabel: "Categoría del recuerdo",
      saveFailed: "No se pudo guardar el recuerdo",
      topic: "Tema",
      content: "Contenido",
      tags: "Etiquetas (separadas por comas)",
      topicLabel: "Tema del recuerdo",
      contentLabel: "Contenido del recuerdo",
      tagsLabel: "Etiquetas del recuerdo",
      tagsPlaceholder: "p. ej., auth, frontend",
      cancel: "Cancelar",
      save: "Guardar",
      confidenceHigh: "Confianza alta",
      confidenceMedium: "Confianza media",
      confidenceLow: "Confianza baja",
      summary: "Resumen automático",
      summaryHelp: "Resumen generado automáticamente de los recuerdos combinados",
      saved: "Guardado {{when}}",
      outside: "De una fuente externa",
      outsideHelp: "El texto procede de algo que Mokun leyó, como una página web, no de ti.",
      untitled: "Recuerdo sin título",
      deleting: "Eliminando",
      edit: "Editar recuerdo {{name}}",
      editTitle: "Editar este recuerdo",
      delete: "Eliminar recuerdo {{name}}",
      deleteTitle: "Eliminar este recuerdo",
      deleteConfirmTitle: "¿Eliminar este recuerdo?",
      deleteConfirmMessage: "«{{topic}}» se eliminará de los recuerdos del agente.",
      deleteConfirmButton: "Eliminar"
    }
  },
  fr: {
    category: {
      projectStructure: "Structure du projet",
      decision: "Décision",
      convention: "Convention",
      fact: "Fait",
      context: "Contexte",
      mistake: "Erreur",
      preference: "Préférence"
    },
    categories: {
      decision: "Décisions",
      convention: "Conventions",
      fact: "Faits",
      preference: "Préférences",
      mistake: "Erreurs"
    },
    header: {
      howItWorks: "Fonctionnement de la mémoire",
      infoRetrieval:
        "L’agent enregistre des faits, des décisions et des conventions au fil du travail. Avant chaque message, les souvenirs les plus pertinents sont récupérés (recherche par mots-clés et recherche sémantique sur l’appareil) et ajoutés au prompt : vous n’avez pas à gérer le contexte vous-même.",
      infoSummaries:
        "Les fiches de synthèse (p. ex. « convention-summary ») sont des condensés automatiques : Mokun fusionne régulièrement les souvenirs liés pour garder une récupération précise.",
      maintenance: "Maintenance (cette session)",
      retrieved: "Récupérés",
      written: "Écrits",
      merged: "Fusionnés (compaction)",
      superseded: "Remplacés",
      add: "Ajouter un souvenir",
      exportMarkdown: "Exporter en Markdown…",
      exportFailed: "Impossible d’exporter les souvenirs",
      refresh: "Actualiser",
      clearAll: "Tout effacer…",
      clearConfirmTitle: "Effacer tous les souvenirs ?",
      clearConfirmMessage:
        "Cela supprime tous les enregistrements de ce projet. L’agent repartira de zéro.",
      clearConfirmButton: "Tout effacer"
    },
    filter: {
      categories: "Filtrer par catégorie",
      showAll: "Afficher tous les souvenirs",
      search: "Rechercher dans les souvenirs",
      searchPlaceholder: "Rechercher dans les souvenirs…",
      clearSearch: "Effacer la recherche"
    },
    view: {
      loadFailed: "Impossible de charger les souvenirs",
      offTitle: "La mémoire est désactivée dans les chats généraux",
      offText:
        "Activez « Utiliser la mémoire dans les chats généraux » ci-dessus pour que Mokun se souvienne d’un chat général à l’autre, ou créez un projet : les projets ont toujours une mémoire.",
      noResults: "Aucun résultat",
      empty: "Aucun souvenir pour l’instant",
      emptyHint:
        "L’agent stocke ici des faits, des décisions et des conventions pendant qu’il travaille. Demandez-lui de «\u202fretenir ceci\u202f» pour commencer.",
      listLabel: "Souvenirs",
      showMore: "Afficher plus"
    },
    row: {
      category: "Catégorie",
      categoryLabel: "Catégorie du souvenir",
      saveFailed: "Impossible d’enregistrer le souvenir",
      topic: "Sujet",
      content: "Contenu",
      tags: "Tags (séparés par des virgules)",
      topicLabel: "Sujet du souvenir",
      contentLabel: "Contenu du souvenir",
      tagsLabel: "Tags du souvenir",
      tagsPlaceholder: "p. ex. auth, frontend",
      cancel: "Annuler",
      save: "Enregistrer",
      confidenceHigh: "Confiance élevée",
      confidenceMedium: "Confiance moyenne",
      confidenceLow: "Confiance faible",
      summary: "Résumé automatique",
      summaryHelp: "Résumé généré automatiquement des souvenirs fusionnés",
      saved: "Enregistré {{when}}",
      outside: "D’une source externe",
      outsideHelp:
        "Le texte provient de quelque chose que Mokun a lu, par exemple une page web, et non de vous.",
      untitled: "Souvenir sans titre",
      deleting: "Suppression",
      edit: "Modifier le souvenir {{name}}",
      editTitle: "Modifier ce souvenir",
      delete: "Supprimer le souvenir {{name}}",
      deleteTitle: "Supprimer ce souvenir",
      deleteConfirmTitle: "Supprimer ce souvenir ?",
      deleteConfirmMessage: "« {{topic}} » sera retiré des souvenirs de l’agent.",
      deleteConfirmButton: "Supprimer"
    }
  },
  "zh-Hans": {
    category: {
      projectStructure: "项目结构",
      decision: "决策",
      convention: "约定",
      fact: "事实",
      context: "上下文",
      mistake: "错误",
      preference: "偏好"
    },
    categories: {
      decision: "决策",
      convention: "约定",
      fact: "事实",
      preference: "偏好",
      mistake: "错误"
    },
    header: {
      howItWorks: "记忆的工作原理",
      infoRetrieval:
        "智能体会在工作中保存事实、决策和约定。每条消息发送前，系统会检索最相关的记忆（关键词 + 设备端语义搜索）并加入提示词——你无需手动管理上下文。",
      infoSummaries:
        "摘要卡片（例如“convention-summary”）是自动生成的压缩记录——Mokun 会定期合并相关记忆，让检索保持精准。",
      maintenance: "维护（本次会话）",
      retrieved: "已检索",
      written: "已写入",
      merged: "已合并（压缩）",
      superseded: "已被取代",
      add: "添加记忆",
      exportMarkdown: "导出为 Markdown…",
      exportFailed: "无法导出记忆",
      refresh: "刷新",
      clearAll: "全部清除…",
      clearConfirmTitle: "清除所有记忆？",
      clearConfirmMessage: "这会移除此项目的所有已存储记录，智能体将从头开始。",
      clearConfirmButton: "全部清除"
    },
    filter: {
      categories: "按类别筛选",
      showAll: "显示所有记忆",
      search: "搜索记忆",
      searchPlaceholder: "搜索记忆…",
      clearSearch: "清除搜索"
    },
    view: {
      loadFailed: "无法加载记忆",
      offTitle: "通用聊天中的记忆已关闭",
      offText:
        "在上方开启“在通用聊天中使用记忆”，让 Mokun 在你的通用聊天之间保持记忆；或者创建一个项目——项目始终拥有记忆。",
      noResults: "无结果",
      empty: "暂无记忆",
      emptyHint: "智能体会在工作时把事实、决策和约定存放在这里。对它说“记住这个”即可开始。",
      listLabel: "记忆",
      showMore: "显示更多"
    },
    row: {
      category: "类别",
      categoryLabel: "记忆类别",
      saveFailed: "无法保存记忆",
      topic: "主题",
      content: "内容",
      tags: "标签（以逗号分隔）",
      topicLabel: "记忆主题",
      contentLabel: "记忆内容",
      tagsLabel: "记忆标签",
      tagsPlaceholder: "例如 auth, frontend",
      cancel: "取消",
      save: "保存",
      confidenceHigh: "可信度高",
      confidenceMedium: "可信度中等",
      confidenceLow: "可信度低",
      summary: "自动摘要",
      summaryHelp: "自动生成的合并记忆摘要",
      saved: "{{when}}保存",
      outside: "来自外部来源",
      outsideHelp: "这段文字来自 Mokun 读取的内容（例如网页），不是你写的。",
      untitled: "未命名记忆",
      deleting: "正在删除",
      edit: "编辑记忆 {{name}}",
      editTitle: "编辑此记忆",
      delete: "删除记忆 {{name}}",
      deleteTitle: "删除此记忆",
      deleteConfirmTitle: "删除此记忆？",
      deleteConfirmMessage: "“{{topic}}”将从智能体的记忆中移除。",
      deleteConfirmButton: "删除"
    }
  },
  ja: {
    category: {
      projectStructure: "プロジェクト構成",
      decision: "決定事項",
      convention: "規約",
      fact: "事実",
      context: "コンテキスト",
      mistake: "ミス",
      preference: "好み"
    },
    categories: {
      decision: "決定事項",
      convention: "規約",
      fact: "事実",
      preference: "好み",
      mistake: "ミス"
    },
    header: {
      howItWorks: "メモリのしくみ",
      infoRetrieval:
        "エージェントは作業中に事実、決定事項、規約を保存します。各メッセージの前に、関連性の高いメモリが取得され（キーワード検索＋デバイス上のセマンティック検索）、プロンプトに追加されます。コンテキストを手動で管理する必要はありません。",
      infoSummaries:
        "要約カード（例：「convention-summary」）は自動的に作成される圧縮版です。Mokun は関連するメモリを定期的に統合し、検索の精度を保ちます。",
      maintenance: "メンテナンス（このセッション）",
      retrieved: "取得",
      written: "書き込み",
      merged: "統合（圧縮）",
      superseded: "置き換え済み",
      add: "メモリを追加",
      exportMarkdown: "Markdown として書き出す…",
      exportFailed: "メモリを書き出せませんでした",
      refresh: "更新",
      clearAll: "すべて消去…",
      clearConfirmTitle: "すべてのメモリを消去しますか？",
      clearConfirmMessage:
        "このプロジェクトに保存されているレコードをすべて削除します。エージェントは最初からやり直します。",
      clearConfirmButton: "すべて消去"
    },
    filter: {
      categories: "カテゴリで絞り込む",
      showAll: "すべてのメモリを表示",
      search: "メモリを検索",
      searchPlaceholder: "メモリを検索…",
      clearSearch: "検索をクリア"
    },
    view: {
      loadFailed: "メモリを読み込めませんでした",
      offTitle: "一般チャットではメモリがオフです",
      offText:
        "上の「一般チャットでメモリを使う」をオンにすると、Mokun が一般のチャットをまたいで覚えられるようになります。またはプロジェクトを作成してください。プロジェクトでは常にメモリが有効です。",
      noResults: "結果なし",
      empty: "メモリはまだありません",
      emptyHint:
        "エージェントは作業中に事実、決定事項、規約をここに保存します。「これを覚えて」と頼んで始めましょう。",
      listLabel: "メモリ",
      showMore: "さらに表示"
    },
    row: {
      category: "カテゴリ",
      categoryLabel: "メモリのカテゴリ",
      saveFailed: "メモリを保存できませんでした",
      topic: "トピック",
      content: "内容",
      tags: "タグ（カンマ区切り）",
      topicLabel: "メモリのトピック",
      contentLabel: "メモリの内容",
      tagsLabel: "メモリのタグ",
      tagsPlaceholder: "例：auth, frontend",
      cancel: "キャンセル",
      save: "保存",
      confidenceHigh: "信頼度：高",
      confidenceMedium: "信頼度：中",
      confidenceLow: "信頼度：低",
      summary: "自動サマリー",
      summaryHelp: "統合されたメモリの自動生成サマリー",
      saved: "保存：{{when}}",
      outside: "外部ソースから取得",
      outsideHelp:
        "このテキストは、Web ページなど Mokun が読み取った内容から取得したものです。自分で入力したものではありません。",
      untitled: "無題のメモリ",
      deleting: "削除中",
      edit: "メモリ「{{name}}」を編集",
      editTitle: "このメモリを編集",
      delete: "メモリ「{{name}}」を削除",
      deleteTitle: "このメモリを削除",
      deleteConfirmTitle: "このメモリを削除しますか？",
      deleteConfirmMessage: "「{{topic}}」はエージェントのメモリから削除されます。",
      deleteConfirmButton: "削除"
    }
  }
};
