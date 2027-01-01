import type { SectionCatalogs } from "../section.js";

const en = {
  working: "Working…",
  dismiss: "Dismiss",
  dismissError: "Dismiss error",
  projectTrust: {
    title: "This project wants to start programs",
    titleNamed: "“{{name}}” wants to start programs",
    explanation:
      "They run on this computer with your permissions. Tick what you know; a change to what starts asks again.",
    connectors: "Connectors",
    hooks: "Hooks (they run on their own)",
    ready: "Ready already, starts nothing",
    found: {
      agents_one: "{{count}} sub-agent",
      agents_other: "{{count}} sub-agents",
      commands_one: "{{count}} command",
      commands_other: "{{count}} commands",
      skills_one: "{{count}} skill",
      skills_other: "{{count}} skills",
      denyRules_one: "{{count}} deny rule",
      denyRules_other: "{{count}} deny rules"
    },
    detailsUnavailable: "Details unavailable",
    noteChanged: "These tools changed since you allowed it and stay off until you tick it:",
    noteBuiltIn: "Built into Mokun: uses Mokun’s own version",
    noteReplaces: "Replaces your connector of the same name in this project",
    block: "Block unticked",
    later: "Later",
    allow: "Allow ticked"
  },
  permission: {
    label: "Permission for {{tool}}",
    purposeHelp: "The agent's own reason. The box above is what will actually run.",
    agentLabel: "Agent:",
    allowOnce: "Allow once",
    denyHelp: "Deny this action",
    close: "Close",
    deny: "Deny",
    refusedFootnote: "Mokun will not run this.",
    unrememberableFootnote: "This cannot be remembered — you will be asked every time."
  },
  userInput: {
    cardLabel: "Answer question",
    asks: "Mokun asks",
    sendShort: "Send",
    question: "Question",
    cancel: "Cancel",
    options: "Options",
    answer: "Answer",
    placeholder: "Type your answer…",
    send: "Send answer",
    fallbackTree: "Tree pickers are not available in this build — type the selected value.",
    fallbackFile: "File pickers are not available in this build — type a project-relative path.",
    fallbackForm: "Form layout is not available in this build — type answers as key=value lines.",
    previous: "Previous question",
    next: "Next question",
    sendAll: "Send every answer"
  },
  errors: {
    allow: "Could not allow {{tool}}",
    deny: "Could not deny {{tool}}",
    permissionUpdate: "Permission update failed",
    permissionUpdateReason: "Permission update failed: {{reason}}",
    sendAnswer: "Could not send the answer",
    cancel: "Could not cancel",
    trustMcp: "Could not trust {{name}}",
    blockMcp: "Could not block {{name}}"
  }
} as const;

export const interactions: SectionCatalogs<typeof en> = {
  en,
  de: {
    working: "Wird ausgeführt…",
    dismiss: "Ausblenden",
    dismissError: "Fehler ausblenden",
    projectTrust: {
      title: "Dieses Projekt möchte Programme starten",
      titleNamed: "„{{name}}“ möchte Programme starten",
      explanation:
        "Sie laufen auf diesem Computer mit deinen Rechten. Hake an, was du kennst. Ändert sich, was gestartet wird, fragt Mokun erneut.",
      connectors: "Connectors",
      hooks: "Hooks (laufen von selbst)",
      ready: "Schon bereit, startet nichts",
      found: {
        agents_one: "{{count}} Sub-Agent",
        agents_other: "{{count}} Sub-Agenten",
        commands_one: "{{count}} Befehl",
        commands_other: "{{count}} Befehle",
        skills_one: "{{count}} Skill",
        skills_other: "{{count}} Skills",
        denyRules_one: "{{count}} Verbot",
        denyRules_other: "{{count}} Verbote"
      },
      detailsUnavailable: "Keine Details verfügbar",
      noteChanged:
        "Diese Tools haben sich seit deiner Freigabe geändert und bleiben aus, bis du ihn anhakst:",
      noteBuiltIn: "In Mokun eingebaut: nutzt Mokuns eigene Version",
      noteReplaces: "Ersetzt in diesem Projekt deinen gleichnamigen Connector",
      block: "Nicht angehakte blockieren",
      later: "Später",
      allow: "Auswahl erlauben"
    },
    permission: {
      label: "Berechtigung für {{tool}}",
      purposeHelp: "Die eigene Begründung des Agenten. Ausgeführt wird, was im Feld darüber steht.",
      agentLabel: "Agent:",
      allowOnce: "Einmal erlauben",
      denyHelp: "Diese Aktion ablehnen",
      close: "Schließen",
      deny: "Ablehnen",
      refusedFootnote: "Mokun führt das nicht aus.",
      unrememberableFootnote: "Das lässt sich nicht merken – du wirst jedes Mal gefragt."
    },
    userInput: {
      cardLabel: "Frage beantworten",
      asks: "Mokun fragt",
      sendShort: "Senden",
      question: "Frage",
      cancel: "Abbrechen",
      options: "Optionen",
      answer: "Antwort",
      placeholder: "Antwort eingeben…",
      send: "Antwort senden",
      fallbackTree: "Baumauswahl ist in diesem Build nicht verfügbar – gib den gewählten Wert ein.",
      fallbackFile:
        "Dateiauswahl ist in diesem Build nicht verfügbar – gib einen Pfad relativ zum Projekt ein.",
      fallbackForm:
        "Formularansicht ist in diesem Build nicht verfügbar – gib Antworten als key=value-Zeilen ein.",
      previous: "Vorherige Frage",
      next: "Nächste Frage",
      sendAll: "Alle Antworten senden"
    },
    errors: {
      allow: "{{tool}} konnte nicht erlaubt werden",
      deny: "{{tool}} konnte nicht abgelehnt werden",
      permissionUpdate: "Berechtigung konnte nicht aktualisiert werden",
      permissionUpdateReason: "Berechtigung konnte nicht aktualisiert werden: {{reason}}",
      sendAnswer: "Die Antwort konnte nicht gesendet werden",
      cancel: "Abbrechen nicht möglich",
      trustMcp: "{{name}} konnte nicht als vertrauenswürdig markiert werden",
      blockMcp: "{{name}} konnte nicht blockiert werden"
    }
  },
  es: {
    working: "Trabajando…",
    dismiss: "Descartar",
    dismissError: "Descartar error",
    projectTrust: {
      title: "Este proyecto quiere iniciar programas",
      titleNamed: "«{{name}}» quiere iniciar programas",
      explanation:
        "Se ejecutan en este equipo con tus permisos. Marca lo que conozcas; si cambia lo que se inicia, Mokun vuelve a preguntar.",
      connectors: "Conectores",
      hooks: "Hooks (se ejecutan solos)",
      ready: "Ya disponible, no inicia nada",
      found: {
        agents_one: "{{count}} subagente",
        agents_many: "{{count}} de subagentes",
        agents_other: "{{count}} subagentes",
        commands_one: "{{count}} comando",
        commands_many: "{{count}} de comandos",
        commands_other: "{{count}} comandos",
        skills_one: "{{count}} skill",
        skills_many: "{{count}} de skills",
        skills_other: "{{count}} skills",
        denyRules_one: "{{count}} prohibición",
        denyRules_many: "{{count}} de prohibiciones",
        denyRules_other: "{{count}} prohibiciones"
      },
      detailsUnavailable: "Detalles no disponibles",
      noteChanged:
        "Estas herramientas cambiaron desde que lo permitiste y seguirán desactivadas hasta que lo marques:",
      noteBuiltIn: "Integrado en Mokun: usa la versión propia de Mokun",
      noteReplaces: "Sustituye en este proyecto a tu conector del mismo nombre",
      block: "Bloquear los no marcados",
      later: "Más tarde",
      allow: "Permitir lo marcado"
    },
    permission: {
      label: "Permiso para {{tool}}",
      purposeHelp:
        "El motivo que da el propio agente. Lo que se ejecutará es lo que aparece en el recuadro de arriba.",
      agentLabel: "Agente:",
      allowOnce: "Permitir una vez",
      denyHelp: "Denegar esta acción",
      close: "Cerrar",
      deny: "Denegar",
      refusedFootnote: "Mokun no ejecutará esto.",
      unrememberableFootnote: "Esto no se puede recordar: se te preguntará cada vez."
    },
    userInput: {
      cardLabel: "Responder pregunta",
      asks: "Mokun pregunta",
      sendShort: "Enviar",
      question: "Pregunta",
      cancel: "Cancelar",
      options: "Opciones",
      answer: "Respuesta",
      placeholder: "Escribe tu respuesta…",
      send: "Enviar respuesta",
      fallbackTree:
        "Los selectores de árbol no están disponibles en esta versión: escribe el valor seleccionado.",
      fallbackFile:
        "Los selectores de archivos no están disponibles en esta versión: escribe una ruta relativa al proyecto.",
      fallbackForm:
        "El diseño de formulario no está disponible en esta versión: escribe las respuestas como líneas key=value.",
      previous: "Pregunta anterior",
      next: "Siguiente pregunta",
      sendAll: "Enviar todas las respuestas"
    },
    errors: {
      allow: "No se pudo permitir {{tool}}",
      deny: "No se pudo denegar {{tool}}",
      permissionUpdate: "No se pudo actualizar el permiso",
      permissionUpdateReason: "No se pudo actualizar el permiso: {{reason}}",
      sendAnswer: "No se pudo enviar la respuesta",
      cancel: "No se pudo cancelar",
      trustMcp: "No se pudo confiar en {{name}}",
      blockMcp: "No se pudo bloquear {{name}}"
    }
  },
  fr: {
    working: "En cours…",
    dismiss: "Ignorer",
    dismissError: "Ignorer l’erreur",
    projectTrust: {
      title: "Ce projet veut démarrer des programmes",
      titleNamed: "« {{name}} » veut démarrer des programmes",
      explanation:
        "Ils s’exécutent sur cet ordinateur avec vos autorisations. Cochez ce que vous connaissez. Si ce qui est démarré change, Mokun redemande.",
      connectors: "Connecteurs",
      hooks: "Hooks (ils s’exécutent d’eux-mêmes)",
      ready: "Déjà prêt, ne démarre rien",
      found: {
        agents_one: "{{count}} sous-agent",
        agents_many: "{{count}} de sous-agents",
        agents_other: "{{count}} sous-agents",
        commands_one: "{{count}} commande",
        commands_many: "{{count}} de commandes",
        commands_other: "{{count}} commandes",
        skills_one: "{{count}} skill",
        skills_many: "{{count}} de skills",
        skills_other: "{{count}} skills",
        denyRules_one: "{{count}} interdiction",
        denyRules_many: "{{count}} d’interdictions",
        denyRules_other: "{{count}} interdictions"
      },
      detailsUnavailable: "Détails indisponibles",
      noteChanged:
        "Ces outils ont changé depuis votre autorisation et restent désactivés tant que vous ne le cochez pas :",
      noteBuiltIn: "Intégré à Mokun : utilise la version de Mokun",
      noteReplaces: "Remplace dans ce projet votre connecteur du même nom",
      block: "Bloquer les non cochés",
      later: "Plus tard",
      allow: "Autoriser la sélection"
    },
    permission: {
      label: "Autorisation pour {{tool}}",
      purposeHelp: "Motif indiqué par l’agent. Seul le contenu du cadre ci-dessus sera exécuté.",
      agentLabel: "Agent :",
      allowOnce: "Autoriser une fois",
      denyHelp: "Refuser cette action",
      close: "Fermer",
      deny: "Refuser",
      refusedFootnote: "Mokun n’exécutera pas ceci.",
      unrememberableFootnote:
        "Ce choix ne peut pas être mémorisé : la question vous sera posée à chaque fois."
    },
    userInput: {
      cardLabel: "Répondre à la question",
      asks: "Mokun demande",
      sendShort: "Envoyer",
      question: "Question",
      cancel: "Annuler",
      options: "Options",
      answer: "Réponse",
      placeholder: "Saisissez votre réponse…",
      send: "Envoyer la réponse",
      fallbackTree:
        "Les sélecteurs arborescents ne sont pas disponibles dans cette version : saisissez la valeur choisie.",
      fallbackFile:
        "Les sélecteurs de fichiers ne sont pas disponibles dans cette version : saisissez un chemin relatif au projet.",
      fallbackForm:
        "La mise en page de formulaire n’est pas disponible dans cette version : saisissez les réponses sous forme de lignes key=value.",
      previous: "Question précédente",
      next: "Question suivante",
      sendAll: "Envoyer toutes les réponses"
    },
    errors: {
      allow: "Impossible d’autoriser {{tool}}",
      deny: "Impossible de refuser {{tool}}",
      permissionUpdate: "Échec de la mise à jour de l’autorisation",
      permissionUpdateReason: "Échec de la mise à jour de l’autorisation : {{reason}}",
      sendAnswer: "Impossible d’envoyer la réponse",
      cancel: "Impossible d’annuler",
      trustMcp: "Impossible d’approuver {{name}}",
      blockMcp: "Impossible de bloquer {{name}}"
    }
  },
  "zh-Hans": {
    working: "正在处理…",
    dismiss: "关闭",
    dismissError: "关闭错误",
    projectTrust: {
      title: "此项目想要启动程序",
      titleNamed: "“{{name}}”想要启动程序",
      explanation:
        "它们会以你的权限在这台计算机上运行。请勾选你了解的内容；启动内容发生变化时，Mokun 会再次询问。",
      connectors: "连接器",
      hooks: "钩子（自动运行）",
      ready: "已可使用，不会启动任何程序",
      found: {
        agents_other: "{{count}} 个子智能体",
        commands_other: "{{count}} 个命令",
        skills_other: "{{count}} 个技能",
        denyRules_other: "{{count}} 条拒绝规则"
      },
      detailsUnavailable: "暂无详细信息",
      noteChanged: "这些工具在你允许之后发生了变化，勾选前保持关闭：",
      noteBuiltIn: "Mokun 内置：使用 Mokun 自带的版本",
      noteReplaces: "在此项目中替换你的同名连接器",
      block: "屏蔽未勾选的",
      later: "稍后",
      allow: "允许所选"
    },
    permission: {
      label: "{{tool}} 的权限",
      purposeHelp: "这是智能体自己给出的理由。实际运行的是上方框中的内容。",
      agentLabel: "智能体：",
      allowOnce: "允许一次",
      denyHelp: "拒绝此操作",
      close: "关闭",
      deny: "拒绝",
      refusedFootnote: "Mokun 不会运行此操作。",
      unrememberableFootnote: "此选择无法记住——每次都会询问你。"
    },
    userInput: {
      cardLabel: "回答问题",
      asks: "Mokun 提问",
      sendShort: "发送",
      question: "问题",
      cancel: "取消",
      options: "选项",
      answer: "回答",
      placeholder: "输入你的回答…",
      send: "发送回答",
      fallbackTree: "此版本不支持树形选择器——请输入所选的值。",
      fallbackFile: "此版本不支持文件选择器——请输入相对于项目的路径。",
      fallbackForm: "此版本不支持表单布局——请按 key=value 逐行输入答案。",
      previous: "上一个问题",
      next: "下一个问题",
      sendAll: "发送所有回答"
    },
    errors: {
      allow: "无法允许 {{tool}}",
      deny: "无法拒绝 {{tool}}",
      permissionUpdate: "权限更新失败",
      permissionUpdateReason: "权限更新失败：{{reason}}",
      sendAnswer: "无法发送回答",
      cancel: "无法取消",
      trustMcp: "无法信任 {{name}}",
      blockMcp: "无法屏蔽 {{name}}"
    }
  },
  ja: {
    working: "作業中…",
    dismiss: "閉じる",
    dismissError: "エラーを閉じる",
    projectTrust: {
      title: "このプロジェクトがプログラムを起動しようとしています",
      titleNamed: "「{{name}}」がプログラムを起動しようとしています",
      explanation:
        "プログラムはこのコンピュータ上で、自分と同じ権限で動作します。知っているものにチェックを入れてください。起動する内容が変わると、Mokun が再度確認します。",
      connectors: "コネクタ",
      hooks: "フック（自動で実行されます）",
      ready: "すでに使えます（何も起動しません）",
      found: {
        agents_other: "{{count}} 個のサブエージェント",
        commands_other: "{{count}} 件のコマンド",
        skills_other: "{{count}} 件のスキル",
        denyRules_other: "拒否ルール {{count}} 件"
      },
      detailsUnavailable: "詳細はありません",
      noteChanged: "次のツールは許可後に変更されました。チェックを入れるまでオフのままです：",
      noteBuiltIn: "Mokun に内蔵：Mokun 独自のバージョンを使用します",
      noteReplaces: "このプロジェクトでは同じ名前の自分のコネクタを置き換えます",
      block: "チェックのないものをブロック",
      later: "後で",
      allow: "選択したものを許可"
    },
    permission: {
      label: "{{tool}} の許可",
      purposeHelp: "エージェント自身による理由です。実際に実行されるのは上の枠の内容です。",
      agentLabel: "エージェント：",
      allowOnce: "今回だけ許可",
      denyHelp: "この操作を拒否",
      close: "閉じる",
      deny: "拒否",
      refusedFootnote: "Mokun はこれを実行しません。",
      unrememberableFootnote: "この選択は覚えられません。毎回確認されます。"
    },
    userInput: {
      cardLabel: "質問に回答",
      asks: "Mokun からの質問",
      sendShort: "送信",
      question: "質問",
      cancel: "キャンセル",
      options: "選択肢",
      answer: "回答",
      placeholder: "回答を入力…",
      send: "回答を送信",
      fallbackTree: "このビルドではツリーピッカーを利用できません。選択した値を入力してください。",
      fallbackFile:
        "このビルドではファイルピッカーを利用できません。プロジェクトからの相対パスを入力してください。",
      fallbackForm:
        "このビルドではフォーム表示を利用できません。回答を key=value 形式で 1 行ずつ入力してください。",
      previous: "前の質問",
      next: "次の質問",
      sendAll: "すべての回答を送信"
    },
    errors: {
      allow: "{{tool}} を許可できませんでした",
      deny: "{{tool}} を拒否できませんでした",
      permissionUpdate: "許可の更新に失敗しました",
      permissionUpdateReason: "許可の更新に失敗しました：{{reason}}",
      sendAnswer: "回答を送信できませんでした",
      cancel: "キャンセルできませんでした",
      trustMcp: "{{name}} を信頼できませんでした",
      blockMcp: "{{name}} をブロックできませんでした"
    }
  }
};
