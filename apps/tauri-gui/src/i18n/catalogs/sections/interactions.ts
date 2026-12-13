import type { SectionCatalogs } from "../section.js";

const en = {
  working: "Working…",
  dismiss: "Dismiss",
  dismissError: "Dismiss error",
  mcpTrust: {
    explanationReserved:
      "This project defines a connector named like one of Mokun’s built-in connectors. A project cannot replace a built-in connector, so Mokun will not start it. Rename it in the repository, or block it for this project.",
    explanationReplacesGlobal:
      "This project defines a connector with the same name as one you set up for all chats, but it launches differently. Mokun keeps running yours until you trust this one. Trust applies to this project and exactly this launch; any change asks again.",
    explanationDefault:
      "This project defines a custom connector (MCP server) that Mokun will not start until you trust it. Trust applies to this project and exactly this launch; any change asks again.",
    transportLocal: "Local (stdio)",
    transportRemote: "Remote (HTTP)",
    transportUnknown: "Unknown transport",
    detailsUnavailable: "Details unavailable",
    sourceFragment: "Config fragment",
    sourceProjectConfig: "Project config",
    unknownLocation: "Unknown location",
    title: "Trust project connector?",
    block: "Block for project",
    notNow: "Not now",
    trust: "Trust connector",
    titleChanged: "Allow changed connector tools?",
    explanationChanged:
      "This connector changed these tools since you allowed it. Mokun keeps them off until you approve the new versions. Approval applies to exactly these declarations; any further change asks again.",
    changedTools: "Changed tools",
    trustChanged: "Allow changed tools",
    dialogLabelChanged: "Review changed tools of connector {{name}}",
    dialogLabel: "Trust connector {{name}}",
    security: "Security",
    securityNote:
      "Custom connectors can run subprocesses, read files, and call network services with your user permissions. Only trust connectors from sources you recognize. Blocking hides this connector for the current project.",
    acknowledge: "I understand this connector can run commands and access data on {{device}}"
  },
  permission: {
    label: "Permission for {{tool}}",
    purposeHelp: "The agent's own reason. The box above is what will actually run.",
    agentLabel: "Agent:",
    allowOnce: "Allow once",
    allow: "Allow",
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
      explanationReserved:
        "Dieses Projekt definiert einen Connector mit dem Namen eines in Mokun eingebauten Connectors. Ein Projekt kann einen eingebauten Connector nicht ersetzen, daher startet Mokun ihn nicht. Benenne ihn im Repository um oder blockiere ihn für dieses Projekt.",
      explanationReplacesGlobal:
        "Dieses Projekt definiert einen Connector mit demselben Namen wie einer, den du für alle Chats eingerichtet hast, der aber anders gestartet wird. Mokun verwendet weiter deinen, bis du diesem Connector vertraust. Das Vertrauen gilt für dieses Projekt und genau diesen Startbefehl; jede Änderung wird erneut abgefragt.",
      explanationDefault:
        "Dieses Projekt definiert einen eigenen Connector (MCP-Server), den Mokun erst startet, wenn du ihm vertraust. Das Vertrauen gilt für dieses Projekt und genau diesen Startbefehl; jede Änderung wird erneut abgefragt.",
      transportLocal: "Lokal (stdio)",
      transportRemote: "Remote (HTTP)",
      transportUnknown: "Unbekannter Transport",
      detailsUnavailable: "Keine Details verfügbar",
      sourceFragment: "Konfigurationsfragment",
      sourceProjectConfig: "Projektkonfiguration",
      unknownLocation: "Unbekannter Ort",
      title: "Projekt-Connector vertrauen?",
      block: "Für Projekt blockieren",
      notNow: "Nicht jetzt",
      trust: "Connector vertrauen",
      titleChanged: "Geänderte Connector-Tools erlauben?",
      explanationChanged:
        "Dieser Connector hat diese Tools geändert, seit du ihn erlaubt hast. Mokun lässt sie ausgeschaltet, bis du die neuen Versionen freigibst. Die Freigabe gilt für genau diese Deklarationen; jede weitere Änderung wird erneut abgefragt.",
      changedTools: "Geänderte Tools",
      trustChanged: "Geänderte Tools erlauben",
      dialogLabelChanged: "Geänderte Tools des Connectors {{name}} prüfen",
      dialogLabel: "Connector {{name}} vertrauen",
      security: "Sicherheit",
      securityNote:
        "Eigene Connectors können Unterprozesse starten, Dateien lesen und Netzwerkdienste mit deinen Benutzerrechten aufrufen. Vertraue nur Connectors aus Quellen, die du kennst. Blockieren blendet diesen Connector für das aktuelle Projekt aus.",
      acknowledge:
        "Mir ist klar, dass dieser Connector Befehle ausführen und auf Daten auf {{device}} zugreifen kann"
    },
    permission: {
      label: "Berechtigung für {{tool}}",
      purposeHelp: "Die eigene Begründung des Agenten. Ausgeführt wird, was im Feld darüber steht.",
      agentLabel: "Agent:",
      allowOnce: "Einmal erlauben",
      allow: "Erlauben",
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
      explanationReserved:
        "Este proyecto define un conector con el nombre de uno de los conectores integrados de Mokun. Un proyecto no puede sustituir un conector integrado, así que Mokun no lo iniciará. Cámbiale el nombre en el repositorio o bloquéalo para este proyecto.",
      explanationReplacesGlobal:
        "Este proyecto define un conector con el mismo nombre que uno que configuraste para todos los chats, pero se inicia de otra forma. Mokun seguirá usando el tuyo hasta que confíes en este. La confianza se aplica a este proyecto y exactamente a este inicio; cualquier cambio volverá a preguntarse.",
      explanationDefault:
        "Este proyecto define un conector personalizado (servidor MCP) que Mokun no iniciará hasta que confíes en él. La confianza se aplica a este proyecto y exactamente a este inicio; cualquier cambio volverá a preguntarse.",
      transportLocal: "Local (stdio)",
      transportRemote: "Remoto (HTTP)",
      transportUnknown: "Transporte desconocido",
      detailsUnavailable: "Detalles no disponibles",
      sourceFragment: "Fragmento de configuración",
      sourceProjectConfig: "Configuración del proyecto",
      unknownLocation: "Ubicación desconocida",
      title: "¿Confiar en el conector del proyecto?",
      block: "Bloquear en el proyecto",
      notNow: "Ahora no",
      trust: "Confiar en el conector",
      titleChanged: "¿Permitir las herramientas modificadas del conector?",
      explanationChanged:
        "Este conector ha cambiado estas herramientas desde que lo permitiste. Mokun las mantiene desactivadas hasta que apruebes las versiones nuevas. La aprobación vale para exactamente estas declaraciones; cualquier otro cambio vuelve a preguntar.",
      changedTools: "Herramientas modificadas",
      trustChanged: "Permitir herramientas modificadas",
      dialogLabelChanged: "Revisar las herramientas modificadas del conector {{name}}",
      dialogLabel: "Confiar en el conector {{name}}",
      security: "Seguridad",
      securityNote:
        "Los conectores personalizados pueden ejecutar subprocesos, leer archivos y llamar a servicios de red con tus permisos de usuario. Confía solo en conectores de fuentes que conozcas. Bloquear oculta este conector en el proyecto actual.",
      acknowledge:
        "Entiendo que este conector puede ejecutar comandos y acceder a datos de {{device}}"
    },
    permission: {
      label: "Permiso para {{tool}}",
      purposeHelp:
        "El motivo que da el propio agente. Lo que se ejecutará es lo que aparece en el recuadro de arriba.",
      agentLabel: "Agente:",
      allowOnce: "Permitir una vez",
      allow: "Permitir",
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
      explanationReserved:
        "Ce projet définit un connecteur portant le nom de l’un des connecteurs intégrés de Mokun. Un projet ne peut pas remplacer un connecteur intégré, Mokun ne le démarrera donc pas. Renommez-le dans le dépôt ou bloquez-le pour ce projet.",
      explanationReplacesGlobal:
        "Ce projet définit un connecteur qui porte le même nom qu’un connecteur que vous avez configuré pour tous les chats, mais qui se lance différemment. Mokun continue d’utiliser le vôtre tant que vous n’approuvez pas celui-ci. L’approbation vaut pour ce projet et exactement ce lancement ; toute modification sera de nouveau soumise.",
      explanationDefault:
        "Ce projet définit un connecteur personnalisé (serveur MCP) que Mokun ne démarrera pas tant que vous ne l’aurez pas approuvé. L’approbation vaut pour ce projet et exactement ce lancement ; toute modification sera de nouveau soumise.",
      transportLocal: "Local (stdio)",
      transportRemote: "Distant (HTTP)",
      transportUnknown: "Transport inconnu",
      detailsUnavailable: "Détails indisponibles",
      sourceFragment: "Fragment de configuration",
      sourceProjectConfig: "Configuration du projet",
      unknownLocation: "Emplacement inconnu",
      title: "Faire confiance au connecteur du projet ?",
      block: "Bloquer pour le projet",
      notNow: "Plus tard",
      trust: "Approuver le connecteur",
      titleChanged: "Autoriser les outils modifiés du connecteur ?",
      explanationChanged:
        "Ce connecteur a modifié ces outils depuis que vous l’avez autorisé. Mokun les laisse désactivés jusqu’à ce que vous approuviez les nouvelles versions. L’approbation s’applique exactement à ces déclarations ; toute nouvelle modification redemande votre accord.",
      changedTools: "Outils modifiés",
      trustChanged: "Autoriser les outils modifiés",
      dialogLabelChanged: "Examiner les outils modifiés du connecteur {{name}}",
      dialogLabel: "Approuver le connecteur {{name}}",
      security: "Sécurité",
      securityNote:
        "Les connecteurs personnalisés peuvent lancer des sous-processus, lire des fichiers et appeler des services réseau avec vos autorisations d’utilisateur. Ne faites confiance qu’aux connecteurs provenant de sources que vous connaissez. Le blocage masque ce connecteur pour le projet actuel.",
      acknowledge:
        "Je comprends que ce connecteur peut exécuter des commandes et accéder aux données de {{device}}"
    },
    permission: {
      label: "Autorisation pour {{tool}}",
      purposeHelp: "Motif indiqué par l’agent. Seul le contenu du cadre ci-dessus sera exécuté.",
      agentLabel: "Agent :",
      allowOnce: "Autoriser une fois",
      allow: "Autoriser",
      denyHelp: "Refuser cette action",
      close: "Fermer",
      deny: "Refuser",
      refusedFootnote: "Mokun n’exécutera pas ceci.",
      unrememberableFootnote:
        "Ce choix ne peut pas être mémorisé — la question vous sera posée à chaque fois."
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
        "Les sélecteurs arborescents ne sont pas disponibles dans cette version — saisissez la valeur choisie.",
      fallbackFile:
        "Les sélecteurs de fichiers ne sont pas disponibles dans cette version — saisissez un chemin relatif au projet.",
      fallbackForm:
        "La mise en page de formulaire n’est pas disponible dans cette version — saisissez les réponses sous forme de lignes key=value.",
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
      explanationReserved:
        "此项目定义的连接器与 Mokun 某个内置连接器同名。项目不能替换内置连接器，因此 Mokun 不会启动它。请在仓库中将其重命名，或在此项目中屏蔽它。",
      explanationReplacesGlobal:
        "此项目定义的连接器与你为所有聊天设置的某个连接器同名，但启动方式不同。在你信任此连接器之前，Mokun 会继续使用你设置的那个。信任仅适用于此项目和这一启动方式；任何更改都会再次询问。",
      explanationDefault:
        "此项目定义了一个自定义连接器（MCP 服务器），在你信任它之前 Mokun 不会启动它。信任仅适用于此项目和这一启动方式；任何更改都会再次询问。",
      transportLocal: "本地（stdio）",
      transportRemote: "远程（HTTP）",
      transportUnknown: "未知传输方式",
      detailsUnavailable: "暂无详细信息",
      sourceFragment: "配置片段",
      sourceProjectConfig: "项目配置",
      unknownLocation: "未知位置",
      title: "信任项目的连接器？",
      block: "在项目中屏蔽",
      notNow: "以后再说",
      trust: "信任连接器",
      titleChanged: "允许连接器已更改的工具吗？",
      explanationChanged:
        "自你允许以来，此连接器更改了这些工具。在你批准新版本之前，Mokun 会让它们保持关闭。批准只适用于这些声明；之后再有更改会再次询问。",
      changedTools: "已更改的工具",
      trustChanged: "允许已更改的工具",
      dialogLabelChanged: "审核连接器 {{name}} 的已更改工具",
      dialogLabel: "信任连接器 {{name}}",
      security: "安全",
      securityNote:
        "自定义连接器可以用你的用户权限运行子进程、读取文件并调用网络服务。只信任来源可靠的连接器。屏蔽会在当前项目中隐藏此连接器。",
      acknowledge: "我了解此连接器可以在{{device}}上运行命令并访问数据"
    },
    permission: {
      label: "{{tool}} 的权限",
      purposeHelp: "这是智能体自己给出的理由。实际运行的是上方框中的内容。",
      agentLabel: "智能体：",
      allowOnce: "允许一次",
      allow: "允许",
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
      explanationReserved:
        "このプロジェクトは、Mokun の組み込みコネクタと同じ名前のコネクタを定義しています。プロジェクトは組み込みコネクタを置き換えられないため、Mokun はこのコネクタを起動しません。リポジトリで名前を変更するか、このプロジェクトでブロックしてください。",
      explanationReplacesGlobal:
        "このプロジェクトは、すべてのチャット用に設定したコネクタと同じ名前のコネクタを定義していますが、起動方法が異なります。このコネクタを信頼するまで、Mokun は設定済みのものを使い続けます。信頼はこのプロジェクトとこの起動内容にのみ適用され、変更があると再度確認します。",
      explanationDefault:
        "このプロジェクトはカスタムコネクタ（MCP サーバ）を定義しています。信頼するまで Mokun はこのコネクタを起動しません。信頼はこのプロジェクトとこの起動内容にのみ適用され、変更があると再度確認します。",
      transportLocal: "ローカル（stdio）",
      transportRemote: "リモート（HTTP）",
      transportUnknown: "不明なトランスポート",
      detailsUnavailable: "詳細はありません",
      sourceFragment: "設定フラグメント",
      sourceProjectConfig: "プロジェクト設定",
      unknownLocation: "不明な場所",
      title: "プロジェクトのコネクタを信頼しますか？",
      block: "プロジェクトでブロック",
      notNow: "後で",
      trust: "コネクタを信頼",
      titleChanged: "変更されたコネクタのツールを許可しますか？",
      explanationChanged:
        "このコネクタは、許可した後にこれらのツールを変更しました。新しいバージョンを承認するまで、Mokun はこれらを無効のままにします。承認はこの宣言内容にのみ適用され、さらに変更があれば再度確認します。",
      changedTools: "変更されたツール",
      trustChanged: "変更されたツールを許可",
      dialogLabelChanged: "コネクタ {{name}} の変更されたツールを確認",
      dialogLabel: "コネクタ {{name}} を信頼",
      security: "セキュリティ",
      securityNote:
        "カスタムコネクタは、ユーザ権限でサブプロセスの実行、ファイルの読み取り、ネットワークサービスの呼び出しができます。信頼できる提供元のコネクタだけを使用してください。ブロックすると、現在のプロジェクトでこのコネクタが非表示になります。",
      acknowledge:
        "このコネクタが {{device}} 上でコマンドを実行し、データにアクセスできることを理解しました"
    },
    permission: {
      label: "{{tool}} の許可",
      purposeHelp: "エージェント自身による理由です。実際に実行されるのは上の枠の内容です。",
      agentLabel: "エージェント：",
      allowOnce: "今回だけ許可",
      allow: "許可",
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
