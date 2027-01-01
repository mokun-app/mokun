import type { SectionCatalogs } from "../section.js";

const en = {
  working: "Working…",
  dismiss: "Dismiss",
  dismissError: "Dismiss error",
  mcpTrust: {
    title: "Start this project’s connectors?",
    explanation:
      "They run on this computer with your permissions. Tick the ones you know; a change to what one starts asks again.",
    detailsUnavailable: "Details unavailable",
    noteChanged: "These tools changed since you allowed it and stay off until you tick it:",
    noteBuiltIn: "Built into Mokun: uses Mokun’s own version",
    noteReplaces: "Replaces your connector of the same name in this project",
    block: "Block unticked",
    notNow: "Not now",
    startNone: "Start connectors",
    start_one: "Start {{count}} connector",
    start_other: "Start {{count}} connectors"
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
    mcpTrust: {
      title: "Connectors dieses Projekts starten?",
      explanation:
        "Sie laufen auf diesem Computer mit deinen Rechten. Hake die an, die du kennst. Ändert sich, was einer startet, fragt Mokun erneut.",
      detailsUnavailable: "Keine Details verfügbar",
      noteChanged:
        "Diese Tools haben sich seit deiner Freigabe geändert und bleiben aus, bis du ihn anhakst:",
      noteBuiltIn: "In Mokun eingebaut: nutzt Mokuns eigene Version",
      noteReplaces: "Ersetzt in diesem Projekt deinen gleichnamigen Connector",
      block: "Nicht angehakte blockieren",
      notNow: "Nicht jetzt",
      startNone: "Connectors starten",
      start_one: "{{count}} Connector starten",
      start_other: "{{count}} Connectors starten"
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
    mcpTrust: {
      title: "¿Iniciar los conectores de este proyecto?",
      explanation:
        "Se ejecutan en este equipo con tus permisos. Marca los que conozcas; si cambia lo que inicia alguno, Mokun vuelve a preguntar.",
      detailsUnavailable: "Detalles no disponibles",
      noteChanged:
        "Estas herramientas cambiaron desde que lo permitiste y seguirán desactivadas hasta que lo marques:",
      noteBuiltIn: "Integrado en Mokun: usa la versión propia de Mokun",
      noteReplaces: "Sustituye en este proyecto a tu conector del mismo nombre",
      block: "Bloquear los no marcados",
      notNow: "Ahora no",
      startNone: "Iniciar conectores",
      start_one: "Iniciar {{count}} conector",
      start_many: "Iniciar {{count}} de conectores",
      start_other: "Iniciar {{count}} conectores"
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
    mcpTrust: {
      title: "Démarrer les connecteurs de ce projet ?",
      explanation:
        "Ils s’exécutent sur cet ordinateur avec vos autorisations. Cochez ceux que vous connaissez. Si ce que l’un d’eux démarre change, Mokun redemande.",
      detailsUnavailable: "Détails indisponibles",
      noteChanged:
        "Ces outils ont changé depuis votre autorisation et restent désactivés tant que vous ne le cochez pas :",
      noteBuiltIn: "Intégré à Mokun : utilise la version de Mokun",
      noteReplaces: "Remplace dans ce projet votre connecteur du même nom",
      block: "Bloquer les non cochés",
      notNow: "Plus tard",
      startNone: "Démarrer les connecteurs",
      start_one: "Démarrer {{count}} connecteur",
      start_many: "Démarrer {{count}} de connecteurs",
      start_other: "Démarrer {{count}} connecteurs"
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
    mcpTrust: {
      title: "启动此项目的连接器？",
      explanation:
        "它们会以你的权限在这台计算机上运行。请勾选你了解的连接器；启动内容发生变化时，Mokun 会再次询问。",
      detailsUnavailable: "暂无详细信息",
      noteChanged: "这些工具在你允许之后发生了变化，勾选前保持关闭：",
      noteBuiltIn: "Mokun 内置：使用 Mokun 自带的版本",
      noteReplaces: "在此项目中替换你的同名连接器",
      block: "屏蔽未勾选的",
      notNow: "以后再说",
      startNone: "启动连接器",
      start_other: "启动 {{count}} 个连接器"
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
    mcpTrust: {
      title: "このプロジェクトのコネクタを起動しますか？",
      explanation:
        "コネクタはこのコンピュータ上で、自分と同じ権限で動作します。知っているものにチェックを入れてください。起動する内容が変わると、Mokun が再度確認します。",
      detailsUnavailable: "詳細はありません",
      noteChanged: "次のツールは許可後に変更されました。チェックを入れるまでオフのままです：",
      noteBuiltIn: "Mokun に内蔵：Mokun 独自のバージョンを使用します",
      noteReplaces: "このプロジェクトでは同じ名前の自分のコネクタを置き換えます",
      block: "チェックのないものをブロック",
      notNow: "後で",
      startNone: "コネクタを起動",
      start_other: "{{count}} 件のコネクタを起動"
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
