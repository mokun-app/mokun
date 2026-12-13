import type { SectionCatalogs } from "../section.js";

const en = {
  fields: {
    baseUrl: "Base URL",
    baseUrlOptional: "Base URL (optional)",
    providerOrder: "Provider order (optional)",
    endpoint: "Endpoint",
    deployments: "Deployments",
    apiKey: "API key",
    apiKeyOptional: "API key (optional)"
  },
  badge: {
    connected: "Connected",
    models_one: "{{count}} model",
    models_other: "{{count}} models"
  },
  limitsSummary: {
    context: "{{value}} context",
    output: "{{value}} output"
  },
  view: {
    testFailed: "Test failed",
    loading: "Loading providers"
  },
  settings: {
    getKey: "Get API key",
    name: "Name",
    customName: "Custom provider name",
    azureHint:
      "Model = your Azure deployment name. Add =model (my-coder=gpt-5.4) when the name differs from the model, so Mokun knows its context window from the start.",
    opencodegoNotice:
      "Models with “Contributor” in their name are used by their provider for training: keep private code out of them. The free models (“-free”) only work inside OpenCode itself and fail here with a 403.",
    desktopOnly: "Credential storage is available in the desktop app only"
  },
  chatgpt: {
    continueWith: "Continue with ChatGPT",
    reauth: "Your ChatGPT sign-in expired. Sign in again to keep using it.",
    waiting: "Waiting for the browser…",
    cancel: "Cancel",
    signedInAs: "Signed in as {{email}}",
    signedIn: "Signed in",
    usingPlan: "Using ChatGPT plan",
    manageUsage: "Manage usage",
    signOut: "Sign out",
    usageDisabled:
      "ChatGPT plan usage is not enabled for this sign-in. Continue with ChatGPT again to enable it.",
    notice:
      "Requests made with this provider use the included usage of your ChatGPT plan. Limits are managed in your ChatGPT settings.",
    statusFailed: "Could not read the ChatGPT sign-in status",
    copyLink: "Copy sign-in link",
    copied: "Link copied",
    copyHint: "Open the link in the browser, profile or container where you want to sign in.",
    copyFailed: "Could not copy the link"
  },
  models: {
    tierAuto: "Auto (catalog)",
    tierFragile: "Fragile",
    tierCapable: "Capable",
    title: "Models",
    refresh: "Refresh model list",
    noModels: "No models listed. Use the reload button to ask the provider again.",
    search: "Search models",
    noMatch: "No models match “{{query}}”",
    tierTitle: "Overrides strictness for local models. Hosted APIs ignore this override.",
    tier: "Local reliability tier"
  },
  limits: {
    label: "Limits for {{model}}",
    context: "Context window",
    output: "Max output",
    sameAs: "Same model as",
    automatic: "Automatic",
    sameAsPlaceholder: "e.g. gpt-5.4",
    note: "Empty uses what the server and the model catalog report. A smaller window the server loaded still wins.",
    useAutomatic: "Use automatic",
    save: "Save limits"
  },
  overview: {
    rename: "Rename",
    renameField: "Model name",
    remove: "Remove from your models"
  },
  row: {
    inChat: "In chat",
    limits: "Model limits"
  },
  status: {
    ok: "Reachable",
    stale: "Out of date · updated {{when}}",
    unreachable: "Unreachable",
    unreachableWithList: "Unreachable · list from {{when}}",
    unchecked: "Not checked"
  },
  banner: {
    title: "Default provider {{name}} is unreachable",
    withError: "{{title}}: {{error}}",
    checkAgain: "Check again",
    checking: "Checking…"
  }
} as const;

export const providers: SectionCatalogs<typeof en> = {
  en,
  de: {
    fields: {
      baseUrl: "Basis-URL",
      baseUrlOptional: "Basis-URL (optional)",
      providerOrder: "Anbieterreihenfolge (optional)",
      endpoint: "Endpunkt",
      deployments: "Deployments",
      apiKey: "API-Schlüssel",
      apiKeyOptional: "API-Schlüssel (optional)"
    },
    badge: {
      connected: "Verbunden",
      models_one: "{{count}} Modell",
      models_other: "{{count}} Modelle"
    },
    limitsSummary: {
      context: "{{value}} Kontext",
      output: "{{value}} Ausgabe"
    },
    view: {
      testFailed: "Test fehlgeschlagen",
      loading: "Anbieter werden geladen"
    },
    settings: {
      getKey: "API-Schlüssel holen",
      name: "Name",
      customName: "Name des eigenen Anbieters",
      azureHint:
        "Modell = Name deines Azure-Deployments. Ergänze =Modell (my-coder=gpt-5.4), wenn der Name vom Modell abweicht, damit Mokun das Kontextfenster von Anfang an kennt.",
      opencodegoNotice:
        "Modelle mit „Contributor“ im Namen nutzt der Anbieter zum Training: Verarbeite damit keinen privaten Code. Die kostenlosen Modelle („-free“) laufen nur innerhalb von OpenCode selbst und scheitern hier mit einem 403.",
      desktopOnly: "Zugangsdaten können nur in der Desktop-App gespeichert werden"
    },
    chatgpt: {
      continueWith: "Continue with ChatGPT",
      reauth:
        "Deine ChatGPT-Anmeldung ist abgelaufen. Melde dich erneut an, um sie weiter zu nutzen.",
      waiting: "Wartet auf den Browser…",
      cancel: "Abbrechen",
      signedInAs: "Angemeldet als {{email}}",
      signedIn: "Angemeldet",
      usingPlan: "ChatGPT-Abo wird verwendet",
      manageUsage: "Nutzung verwalten",
      signOut: "Abmelden",
      usageDisabled:
        "Die Nutzung des ChatGPT-Abos ist für diese Anmeldung nicht aktiviert. Wähle erneut „Continue with ChatGPT“, um sie zu aktivieren.",
      notice:
        "Anfragen über diesen Anbieter verbrauchen das im ChatGPT-Abo enthaltene Kontingent. Limits verwaltest du in den ChatGPT-Einstellungen.",
      statusFailed: "ChatGPT-Anmeldestatus konnte nicht gelesen werden",
      copyLink: "Anmeldelink kopieren",
      copied: "Link kopiert",
      copyHint:
        "Öffne den Link in dem Browser, Profil oder Container, in dem du dich anmelden möchtest.",
      copyFailed: "Link konnte nicht kopiert werden"
    },
    models: {
      tierAuto: "Automatisch (Katalog)",
      tierFragile: "Empfindlich",
      tierCapable: "Leistungsfähig",
      title: "Modelle",
      refresh: "Modellliste aktualisieren",
      noModels:
        "Keine Modelle gelistet. Mit dem Aktualisieren-Knopf fragst du den Anbieter erneut.",
      search: "Modelle suchen",
      noMatch: "Keine Modelle passen zu „{{query}}“",
      tierTitle:
        "Überschreibt die Strenge für lokale Modelle. Gehostete APIs ignorieren diese Einstellung.",
      tier: "Zuverlässigkeitsstufe (lokal)"
    },
    limits: {
      label: "Limits für {{model}}",
      context: "Kontextfenster",
      output: "Max. Ausgabe",
      sameAs: "Gleiches Modell wie",
      automatic: "Automatisch",
      sameAsPlaceholder: "z. B. gpt-5.4",
      note: "Leer verwendet, was Server und Modellkatalog melden. Ein kleineres Fenster, das der Server geladen hat, hat trotzdem Vorrang.",
      useAutomatic: "Automatisch verwenden",
      save: "Limits speichern"
    },
    overview: {
      rename: "Umbenennen",
      renameField: "Modellname",
      remove: "Aus deinen Modellen entfernen"
    },
    row: {
      inChat: "Im Chat",
      limits: "Modell-Limits"
    },
    status: {
      ok: "Erreichbar",
      stale: "Veraltet · aktualisiert {{when}}",
      unreachable: "Nicht erreichbar",
      unreachableWithList: "Nicht erreichbar · Liste von {{when}}",
      unchecked: "Nicht geprüft"
    },
    banner: {
      title: "Standardanbieter {{name}} ist nicht erreichbar",
      withError: "{{title}}: {{error}}",
      checkAgain: "Erneut prüfen",
      checking: "Wird geprüft…"
    }
  },
  es: {
    fields: {
      baseUrl: "URL base",
      baseUrlOptional: "URL base (opcional)",
      providerOrder: "Orden de proveedores (opcional)",
      endpoint: "Endpoint",
      deployments: "Despliegues",
      apiKey: "Clave de API",
      apiKeyOptional: "Clave de API (opcional)"
    },
    badge: {
      connected: "Conectado",
      models_one: "{{count}} modelo",
      models_many: "{{count}} de modelos",
      models_other: "{{count}} modelos"
    },
    limitsSummary: {
      context: "{{value}} de contexto",
      output: "{{value}} de salida"
    },
    view: {
      testFailed: "Error en la prueba",
      loading: "Cargando proveedores"
    },
    settings: {
      getKey: "Obtener clave de API",
      name: "Nombre",
      customName: "Nombre del proveedor personalizado",
      azureHint:
        "Modelo = nombre de tu despliegue de Azure. Añade =modelo (my-coder=gpt-5.4) cuando el nombre no coincida con el modelo, para que Mokun conozca su ventana de contexto desde el principio.",
      opencodegoNotice:
        "Los modelos con «Contributor» en el nombre se usan para entrenamiento: no los uses con código privado. Los modelos gratuitos («-free») solo funcionan dentro de OpenCode y aquí fallan con un 403.",
      desktopOnly: "El almacenamiento de credenciales solo está disponible en la app de escritorio"
    },
    chatgpt: {
      continueWith: "Continue with ChatGPT",
      reauth:
        "Tu inicio de sesión de ChatGPT caducó. Vuelve a iniciar sesión para seguir usándolo.",
      waiting: "Esperando al navegador…",
      cancel: "Cancelar",
      signedInAs: "Sesión iniciada como {{email}}",
      signedIn: "Sesión iniciada",
      usingPlan: "Usando el plan de ChatGPT",
      manageUsage: "Administrar el uso",
      signOut: "Cerrar sesión",
      usageDisabled:
        "El uso del plan de ChatGPT no está activado para este inicio de sesión. Elige de nuevo «Continue with ChatGPT» para activarlo.",
      notice:
        "Las solicitudes con este proveedor consumen el uso incluido en tu plan de ChatGPT. Los límites se administran en los ajustes de ChatGPT.",
      statusFailed: "No se pudo leer el estado del inicio de sesión de ChatGPT",
      copyLink: "Copiar enlace de inicio de sesión",
      copied: "Enlace copiado",
      copyHint: "Abre el enlace en el navegador, perfil o contenedor donde quieras iniciar sesión.",
      copyFailed: "No se pudo copiar el enlace"
    },
    models: {
      tierAuto: "Automático (catálogo)",
      tierFragile: "Frágil",
      tierCapable: "Capaz",
      title: "Modelos",
      refresh: "Actualizar lista de modelos",
      noModels:
        "No hay modelos listados. Con el botón de recarga vuelves a preguntar al proveedor.",
      search: "Buscar modelos",
      noMatch: "Ningún modelo coincide con «{{query}}»",
      tierTitle:
        "Anula el nivel de exigencia para modelos locales. Las API alojadas ignoran este ajuste.",
      tier: "Nivel de fiabilidad local"
    },
    limits: {
      label: "Límites de {{model}}",
      context: "Ventana de contexto",
      output: "Salida máxima",
      sameAs: "Mismo modelo que",
      automatic: "Automático",
      sameAsPlaceholder: "p. ej., gpt-5.4",
      note: "Si está vacío, se usa lo que indican el servidor y el catálogo de modelos. Una ventana más pequeña cargada por el servidor sigue teniendo prioridad.",
      useAutomatic: "Usar automático",
      save: "Guardar límites"
    },
    overview: {
      rename: "Renombrar",
      renameField: "Nombre del modelo",
      remove: "Quitar de tus modelos"
    },
    row: {
      inChat: "En el chat",
      limits: "Límites del modelo"
    },
    status: {
      ok: "Accesible",
      stale: "Desactualizado · actualizado {{when}}",
      unreachable: "Inaccesible",
      unreachableWithList: "Inaccesible · lista de {{when}}",
      unchecked: "Sin comprobar"
    },
    banner: {
      title: "El proveedor predeterminado {{name}} está inaccesible",
      withError: "{{title}}: {{error}}",
      checkAgain: "Comprobar de nuevo",
      checking: "Revisando…"
    }
  },
  fr: {
    fields: {
      baseUrl: "URL de base",
      baseUrlOptional: "URL de base (facultatif)",
      providerOrder: "Ordre des fournisseurs (facultatif)",
      endpoint: "Point de terminaison",
      deployments: "Déploiements",
      apiKey: "Clé d’API",
      apiKeyOptional: "Clé d’API (facultatif)"
    },
    badge: {
      connected: "Connecté",
      models_one: "{{count}} modèle",
      models_many: "{{count}} de modèles",
      models_other: "{{count}} modèles"
    },
    limitsSummary: {
      context: "{{value}} de contexte",
      output: "{{value}} en sortie"
    },
    view: {
      testFailed: "Échec du test",
      loading: "Chargement des fournisseurs"
    },
    settings: {
      getKey: "Obtenir une clé d’API",
      name: "Nom",
      customName: "Nom du fournisseur personnalisé",
      azureHint:
        "Modèle = nom de votre déploiement Azure. Ajoutez =modèle (my-coder=gpt-5.4) si le nom diffère du modèle, pour que Mokun connaisse sa fenêtre de contexte dès le départ.",
      opencodegoNotice:
        "Les modèles dont le nom contient « Contributor » servent à l’entraînement : n’y mettez pas de code privé. Les modèles gratuits (« -free ») ne fonctionnent que dans OpenCode même et échouent ici avec une erreur 403.",
      desktopOnly: "Le stockage des identifiants n’est disponible que dans l’app de bureau"
    },
    chatgpt: {
      continueWith: "Continue with ChatGPT",
      reauth: "Votre connexion à ChatGPT a expiré. Reconnectez-vous pour continuer à l’utiliser.",
      waiting: "En attente du navigateur…",
      cancel: "Annuler",
      signedInAs: "Connecté en tant que {{email}}",
      signedIn: "Connecté",
      usingPlan: "Abonnement ChatGPT utilisé",
      manageUsage: "Gérer l’utilisation",
      signOut: "Se déconnecter",
      usageDisabled:
        "L’utilisation de l’abonnement ChatGPT n’est pas activée pour cette connexion. Choisissez de nouveau « Continue with ChatGPT » pour l’activer.",
      notice:
        "Les requêtes envoyées avec ce fournisseur consomment le quota inclus dans votre abonnement ChatGPT. Les limites se gèrent dans les paramètres de ChatGPT.",
      statusFailed: "Impossible de lire l’état de la connexion à ChatGPT",
      copyLink: "Copier le lien de connexion",
      copied: "Lien copié",
      copyHint:
        "Ouvrez le lien dans le navigateur, le profil ou le conteneur où vous souhaitez vous connecter.",
      copyFailed: "Impossible de copier le lien"
    },
    models: {
      tierAuto: "Auto (catalogue)",
      tierFragile: "Fragile",
      tierCapable: "Performant",
      title: "Modèles",
      refresh: "Actualiser la liste des modèles",
      noModels:
        "Aucun modèle listé. Le bouton d’actualisation interroge de nouveau le fournisseur.",
      search: "Rechercher des modèles",
      noMatch: "Aucun modèle ne correspond à « {{query}} »",
      tierTitle:
        "Remplace le niveau d’exigence pour les modèles locaux. Les API hébergées ignorent ce paramètre.",
      tier: "Niveau de fiabilité local"
    },
    limits: {
      label: "Limites de {{model}}",
      context: "Fenêtre de contexte",
      output: "Sortie max.",
      sameAs: "Même modèle que",
      automatic: "Automatique",
      sameAsPlaceholder: "p. ex. gpt-5.4",
      note: "Vide : utilise ce qu’indiquent le serveur et le catalogue de modèles. Une fenêtre plus petite chargée par le serveur reste prioritaire.",
      useAutomatic: "Utiliser le réglage automatique",
      save: "Enregistrer les limites"
    },
    overview: {
      rename: "Renommer",
      renameField: "Nom du modèle",
      remove: "Retirer de vos modèles"
    },
    row: {
      inChat: "Dans le chat",
      limits: "Limites du modèle"
    },
    status: {
      ok: "Joignable",
      stale: "Obsolète · mis à jour {{when}}",
      unreachable: "Injoignable",
      unreachableWithList: "Injoignable · liste mise à jour {{when}}",
      unchecked: "Non vérifié"
    },
    banner: {
      title: "Le fournisseur par défaut {{name}} est injoignable",
      withError: "{{title}} : {{error}}",
      checkAgain: "Vérifier à nouveau",
      checking: "Vérification…"
    }
  },
  "zh-Hans": {
    fields: {
      baseUrl: "基础 URL",
      baseUrlOptional: "基础 URL（可选）",
      providerOrder: "提供商顺序（可选）",
      endpoint: "端点",
      deployments: "部署",
      apiKey: "API 密钥",
      apiKeyOptional: "API 密钥（可选）"
    },
    badge: {
      connected: "已连接",
      models_other: "{{count}} 个模型"
    },
    limitsSummary: {
      context: "上下文 {{value}}",
      output: "输出 {{value}}"
    },
    view: {
      testFailed: "测试失败",
      loading: "正在加载提供商"
    },
    settings: {
      getKey: "获取 API 密钥",
      name: "名称",
      customName: "自定义提供商名称",
      azureHint:
        "模型 = 你的 Azure 部署名称。若名称与模型不同，请添加 =模型（my-coder=gpt-5.4），以便 Mokun 从一开始就知道其上下文窗口。",
      opencodegoNotice:
        "名称中含有“Contributor”的模型会被提供商用于训练：请勿用它们处理私有代码。免费模型（“-free”）仅能在 OpenCode 内使用，在此处会以 403 报错。",
      desktopOnly: "凭据存储仅在桌面应用中可用"
    },
    chatgpt: {
      continueWith: "Continue with ChatGPT",
      reauth: "ChatGPT 登录已过期。请重新登录以继续使用。",
      waiting: "正在等待浏览器…",
      cancel: "取消",
      signedInAs: "已登录为 {{email}}",
      signedIn: "已登录",
      usingPlan: "正在使用 ChatGPT 订阅",
      manageUsage: "管理用量",
      signOut: "退出登录",
      usageDisabled: "此登录未启用 ChatGPT 订阅用量。请再次选择“Continue with ChatGPT”以启用。",
      notice:
        "使用此提供商发出的请求会消耗 ChatGPT 订阅中包含的用量。额度可在 ChatGPT 设置中管理。",
      statusFailed: "无法读取 ChatGPT 登录状态",
      copyLink: "复制登录链接",
      copied: "链接已复制",
      copyHint: "请在你想用来登录的浏览器、配置文件或容器中打开该链接。",
      copyFailed: "无法复制链接"
    },
    models: {
      tierAuto: "自动（目录）",
      tierFragile: "不稳定",
      tierCapable: "强大",
      title: "模型",
      refresh: "刷新模型列表",
      noModels: "未列出任何模型。点击刷新按钮可再次询问提供商。",
      search: "搜索模型",
      noMatch: "没有与“{{query}}”匹配的模型",
      tierTitle: "覆盖本地模型的严格程度。托管 API 会忽略此设置。",
      tier: "本地可靠性等级"
    },
    limits: {
      label: "{{model}} 的限制",
      context: "上下文窗口",
      output: "最大输出",
      sameAs: "等同于模型",
      automatic: "自动",
      sameAsPlaceholder: "例如 gpt-5.4",
      note: "留空则使用服务器和模型目录报告的值。服务器加载的较小窗口仍然优先。",
      useAutomatic: "改用自动",
      save: "保存限制"
    },
    overview: {
      rename: "重命名",
      renameField: "模型名称",
      remove: "从你的模型中移除"
    },
    row: {
      inChat: "聊天中",
      limits: "模型限制"
    },
    status: {
      ok: "可访问",
      stale: "已过期 · 更新于 {{when}}",
      unreachable: "无法访问",
      unreachableWithList: "无法访问 · 列表来自 {{when}}",
      unchecked: "未检查"
    },
    banner: {
      title: "默认提供商 {{name}} 无法访问",
      withError: "{{title}}：{{error}}",
      checkAgain: "重新检查",
      checking: "正在检查…"
    }
  },
  ja: {
    fields: {
      baseUrl: "ベース URL",
      baseUrlOptional: "ベース URL（任意）",
      providerOrder: "プロバイダの順序（任意）",
      endpoint: "エンドポイント",
      deployments: "デプロイ",
      apiKey: "API キー",
      apiKeyOptional: "API キー（任意）"
    },
    badge: {
      connected: "接続済み",
      models_other: "{{count}} 個のモデル"
    },
    limitsSummary: {
      context: "コンテキスト {{value}}",
      output: "出力 {{value}}"
    },
    view: {
      testFailed: "テストに失敗しました",
      loading: "プロバイダを読み込み中"
    },
    settings: {
      getKey: "API キーを取得",
      name: "名前",
      customName: "カスタムプロバイダの名前",
      azureHint:
        "モデル = Azure のデプロイメント名です。名前がモデルと異なる場合は =モデル（my-coder=gpt-5.4）を付け加えてください。Mokun が最初からコンテキストウインドウを把握できます。",
      opencodegoNotice:
        "名前に「Contributor」を含むモデルは、提供元が学習に利用します。非公開のコードには使わないでください。無料モデル（「-free」）は OpenCode 内でのみ動作し、ここでは 403 エラーで失敗します。",
      desktopOnly: "認証情報の保存はデスクトップアプリでのみ利用できます"
    },
    chatgpt: {
      continueWith: "Continue with ChatGPT",
      reauth:
        "ChatGPT のサインインの有効期限が切れました。引き続き使うには、もう一度サインインしてください。",
      waiting: "ブラウザを待機中…",
      cancel: "キャンセル",
      signedInAs: "{{email}} でサインイン中",
      signedIn: "サインイン済み",
      usingPlan: "ChatGPT のプランを使用中",
      manageUsage: "使用量を管理",
      signOut: "サインアウト",
      usageDisabled:
        "このサインインでは ChatGPT のプランの使用が有効になっていません。有効にするには、もう一度「Continue with ChatGPT」を選択してください。",
      notice:
        "このプロバイダでのリクエストには、ChatGPT のプランに含まれる使用枠が使われます。上限は ChatGPT の設定で管理できます。",
      statusFailed: "ChatGPT のサインイン状態を読み取れませんでした",
      copyLink: "サインインリンクをコピー",
      copied: "リンクをコピーしました",
      copyHint: "サインインしたいブラウザ、プロファイル、またはコンテナでリンクを開いてください。",
      copyFailed: "リンクをコピーできませんでした"
    },
    models: {
      tierAuto: "自動（カタログ）",
      tierFragile: "不安定",
      tierCapable: "高性能",
      title: "モデル",
      refresh: "モデル一覧を更新",
      noModels: "モデルが一覧にありません。更新ボタンでもう一度プロバイダに問い合わせられます。",
      search: "モデルを検索",
      noMatch: "「{{query}}」に一致するモデルはありません",
      tierTitle: "ローカルモデルの厳格さを上書きします。ホスト型 API ではこの設定は無視されます。",
      tier: "ローカルの信頼性レベル"
    },
    limits: {
      label: "{{model}} の上限",
      context: "コンテキストウインドウ",
      output: "最大出力",
      sameAs: "同等のモデル",
      automatic: "自動",
      sameAsPlaceholder: "例：gpt-5.4",
      note: "空欄の場合はサーバとモデルカタログの値を使います。サーバが読み込んだウインドウの方が小さい場合はそちらが優先されます。",
      useAutomatic: "自動にする",
      save: "上限を保存"
    },
    overview: {
      rename: "名前を変更",
      renameField: "モデル名",
      remove: "自分のモデルから削除"
    },
    row: {
      inChat: "チャットで使用中",
      limits: "モデルの上限"
    },
    status: {
      ok: "接続可能",
      stale: "古い情報 · {{when}} に更新",
      unreachable: "接続できません",
      unreachableWithList: "接続不可 · {{when}} に取得した一覧",
      unchecked: "未確認"
    },
    banner: {
      title: "デフォルトのプロバイダ {{name}} に接続できません",
      withError: "{{title}}：{{error}}",
      checkAgain: "もう一度確認",
      checking: "確認中…"
    }
  }
};
