import type { SectionCatalogs } from "../section.js";

const en = {
  list: {
    label: "Providers",
    allModels: "All models",
    connected: "Connected",
    add: "Add provider",
    inUse: "In use",
    selected: "selected",
    searchProviders: "Search providers…"
  },
  kind: {
    apiKey: "API key",
    local: "On {{device}}",
    custom: "Custom endpoint",
    plan: "ChatGPT plan"
  },
  line: {
    models_one: "{{kind}} · {{count}} model",
    models_other: "{{kind}} · {{count}} models",
    unreachable: "{{kind}} · unreachable",
    keyRejected_one: "Key rejected · {{count}} model paused",
    keyRejected_other: "Key rejected · {{count}} models paused",
    keyRejectedBare: "Key rejected",
    signInExpired_one: "Sign-in expired · {{count}} model paused",
    signInExpired_other: "Sign-in expired · {{count}} models paused",
    signInExpiredBare: "Sign-in expired",
    needsKey: "Needs an API key",
    needsKeyPaused_one: "Needs an API key · {{count}} model paused",
    needsKeyPaused_other: "Needs an API key · {{count}} models paused",
    notSignedIn: "Not signed in",
    chooseModels: "Choose models"
  },
  status: {
    keyWorksModels_one: "Key works · {{count}} model listed",
    keyWorksModels_other: "Key works · {{count}} models listed",
    reachableModels_one: "Reachable · {{count}} model listed",
    reachableModels_other: "Reachable · {{count}} models listed",
    keyRejected: "Key rejected",
    signInExpired: "Sign-in expired",
    notSetUp: "Not set up yet"
  },
  header: { serves: "Serves this chat", remove: "Remove…", removeLabel: "Remove {{name}}" },
  connection: { title: "Connection", account: "Account" },
  field: { default: "Default · {{url}}" },
  note: {
    providerOrder: "When set, requests go only to these hosts, in this order, with no fallback."
  },
  key: {
    placeholder: "Paste the key and press Enter",
    hint: "Paste the key and press Enter. Mokun checks it right away and stores it in {{store}}.",
    savedIn: "Saved in {{store}}",
    rejected: "Saved key was rejected",
    replace: "Replace…",
    replaceKey: "Replace key…"
  },
  store: {
    windows: "Windows Credential Manager",
    mac: "Keychain",
    system: "the system keyring"
  },
  models: {
    filter: "Filter models",
    tabMenu: "In chat menu · {{count}}",
    tabAll: "All · {{count}}",
    inMenu_one: "{{count}} in the chat menu",
    inMenu_other: "{{count}} in the chat menu",
    searchPlaceholder: "Search models…",
    matches: "{{shown}} of {{total}} match “{{query}}”",
    listFrom: "From the list of {{when}}",
    chooseTitle: "Choose at least one model",
    chooseBody: "{{provider}} shows up in the chat menu once a model is on.",
    pausedTitle_one: "{{count}} model paused",
    pausedTitle_other: "{{count}} models paused",
    pausedBody_one:
      "It stays in your list and comes back by itself once the connection works again. In the chat menu it shows greyed out with “Needs key”.",
    pausedBody_other:
      "They stay in your list and come back by themselves once the connection works again. In the chat menu they show greyed out with “Needs key”.",
    needsKeyTitle: "Models appear once the connection works",
    needsKeyBody: "Then you pick which of them show up in the chat menu."
  },
  model: {
    paused: "Paused",
    pausedLabel: "{{model}}, paused, needs key",
    onlyOne: "The only model in the chat menu: it stays on."
  },
  inUseOff: {
    title: "Chats run on this model",
    body: "If you turn it off, chats continue with {{model}} from {{provider}}. You can pick another one in the chat menu any time.",
    keep: "Keep it on",
    turnOff: "Turn off and switch"
  },
  banner: {
    title: "No answer from {{name}}",
    hint: "Is the server running? Models already checked stay in the list.",
    hintWithList:
      "Is the server running? The model list below is from {{when}} and still usable once it answers."
  },
  all: {
    subtitle: "Everything in the chat menu, across providers",
    emptyTitle: "No models in the chat menu yet",
    emptyBody: "Add a provider and switch on the models you want.",
    providerSettings: "Provider settings",
    renameHint: "Enter saves · Esc cancels",
    context: "{{size}} context"
  },
  remove: {
    title: "Remove {{name}}?",
    models_one: "Its connection settings are deleted and its {{count}} model leaves the chat menu.",
    models_other:
      "Its connection settings are deleted and its {{count}} models leave the chat menu.",
    settingsOnly: "Its connection settings are deleted.",
    switch: "Chats switch to {{model}} from {{provider}}.",
    irreversible: "This can’t be undone.",
    confirm: "Remove"
  },
  error: {
    url: "Enter a web address starting with http:// or https://.",
    port: "Port must be between 1 and 65535. Nothing is saved until the address is valid.",
    name: "Enter a name for this provider."
  },
  setup: {
    found: "Found on {{device}}",
    plan: "Sign in with a plan",
    compatible: "Any OpenAI-compatible server",
    keys: "With an API key",
    connect: "Connect",
    signIn: "Sign in…",
    add: "Add…",
    addKey: "Add key…",
    answers: "Answers on port {{port}}",
    showAll_one: "All {{count}} provider with an API key…",
    showAll_other: "All {{count}} providers with an API key…"
  },
  empty: {
    title: "Connect a model to start",
    subtitle:
      "One running on {{device}}, a plan you already pay for, or an API key. You can add more later.",
    store: "API keys are stored in {{store}}."
  },
  offline: {
    title: "Waiting for Mokun’s engine",
    body: "Providers are stored by the engine, so this page needs it. It reconnects by itself; your keys and models are safe.",
    reconnecting: "Reconnecting…",
    tryNow: "Try now"
  },
  back: "Providers",
  announce: {
    keyWorks_one: "{{name}}: key works, {{count}} model",
    keyWorks_other: "{{name}}: key works, {{count}} models",
    keyRejected: "{{name}}: saved key was rejected",
    reachable_one: "{{name}} answers, {{count}} model",
    reachable_other: "{{name}} answers, {{count}} models",
    removed: "{{name}} removed"
  },
  picker: {
    needsKey: "Needs key",
    openProvider: "Open provider"
  },
  search: {
    limitsTitle: "Model limits",
    limitsSubtitle: "Context window and max output per model",
    addTitle: "Add a provider",
    addSubtitle: "A server, a plan, a custom endpoint or an API key"
  }
} as const;

export const providerPane: SectionCatalogs<typeof en> = {
  en,
  de: {
    list: {
      label: "Anbieter",
      allModels: "Alle Modelle",
      connected: "Verbunden",
      add: "Anbieter hinzufügen",
      inUse: "In Verwendung",
      selected: "ausgewählt",
      searchProviders: "Anbieter suchen…"
    },
    kind: {
      apiKey: "API-Schlüssel",
      local: "Auf {{device}}",
      custom: "Eigener Endpunkt",
      plan: "ChatGPT-Abo"
    },
    line: {
      models_one: "{{kind}} · {{count}} Modell",
      models_other: "{{kind}} · {{count}} Modelle",
      unreachable: "{{kind}} · nicht erreichbar",
      keyRejected_one: "Schlüssel abgelehnt · {{count}} Modell pausiert",
      keyRejected_other: "Schlüssel abgelehnt · {{count}} Modelle pausiert",
      keyRejectedBare: "Schlüssel abgelehnt",
      signInExpired_one: "Anmeldung abgelaufen · {{count}} Modell pausiert",
      signInExpired_other: "Anmeldung abgelaufen · {{count}} Modelle pausiert",
      signInExpiredBare: "Anmeldung abgelaufen",
      needsKey: "API-Schlüssel nötig",
      needsKeyPaused_one: "API-Schlüssel nötig · {{count}} Modell pausiert",
      needsKeyPaused_other: "API-Schlüssel nötig · {{count}} Modelle pausiert",
      notSignedIn: "Nicht angemeldet",
      chooseModels: "Modelle wählen"
    },
    status: {
      keyWorksModels_one: "Schlüssel funktioniert · {{count}} Modell gelistet",
      keyWorksModels_other: "Schlüssel funktioniert · {{count}} Modelle gelistet",
      reachableModels_one: "Erreichbar · {{count}} Modell gelistet",
      reachableModels_other: "Erreichbar · {{count}} Modelle gelistet",
      keyRejected: "Schlüssel abgelehnt",
      signInExpired: "Anmeldung abgelaufen",
      notSetUp: "Noch nicht eingerichtet"
    },
    header: {
      serves: "Bedient diesen Chat",
      remove: "Entfernen…",
      removeLabel: "{{name}} entfernen"
    },
    connection: { title: "Verbindung", account: "Konto" },
    field: { default: "Standard · {{url}}" },
    note: {
      providerOrder:
        "Wenn gesetzt, gehen Anfragen nur an diese Hosts, in dieser Reihenfolge und ohne Ausweichen."
    },
    key: {
      placeholder: "Schlüssel einfügen und Eingabetaste drücken",
      hint: "Füge den Schlüssel ein und drücke die Eingabetaste. Mokun prüft ihn sofort und speichert ihn sicher ({{store}}).",
      savedIn: "Gespeichert ({{store}})",
      rejected: "Gespeicherter Schlüssel wurde abgelehnt",
      replace: "Ersetzen…",
      replaceKey: "Schlüssel ersetzen…"
    },
    store: {
      windows: "Windows-Anmeldeinformationsverwaltung",
      mac: "Schlüsselbund",
      system: "System-Schlüsselbund"
    },
    models: {
      filter: "Modelle filtern",
      tabMenu: "Im Chat-Menü · {{count}}",
      tabAll: "Alle · {{count}}",
      inMenu_one: "{{count}} im Chat-Menü",
      inMenu_other: "{{count}} im Chat-Menü",
      searchPlaceholder: "Modelle durchsuchen…",
      matches: "{{shown}} von {{total}} passen zu „{{query}}“",
      listFrom: "Aus der Liste von {{when}}",
      chooseTitle: "Wähle mindestens ein Modell",
      chooseBody: "{{provider}} erscheint im Chat-Menü, sobald ein Modell eingeschaltet ist.",
      pausedTitle_one: "{{count}} Modell pausiert",
      pausedTitle_other: "{{count}} Modelle pausiert",
      pausedBody_one:
        "Es bleibt in deiner Liste und kehrt von selbst zurück, sobald die Verbindung wieder funktioniert. Im Chat-Menü erscheint es ausgegraut mit „Schlüssel nötig“.",
      pausedBody_other:
        "Sie bleiben in deiner Liste und kehren von selbst zurück, sobald die Verbindung wieder funktioniert. Im Chat-Menü erscheinen sie ausgegraut mit „Schlüssel nötig“.",
      needsKeyTitle: "Modelle erscheinen, sobald die Verbindung funktioniert",
      needsKeyBody: "Danach wählst du aus, welche davon im Chat-Menü auftauchen."
    },
    model: {
      paused: "Pausiert",
      pausedLabel: "{{model}}, pausiert, Schlüssel nötig",
      onlyOne: "Das einzige Modell im Chat-Menü: Es bleibt eingeschaltet."
    },
    inUseOff: {
      title: "Chats laufen auf diesem Modell",
      body: "Wenn du es ausschaltest, laufen Chats mit {{model}} von {{provider}} weiter. Im Chat-Menü kannst du jederzeit ein anderes wählen.",
      keep: "Eingeschaltet lassen",
      turnOff: "Ausschalten und wechseln"
    },
    banner: {
      title: "Keine Antwort von {{name}}",
      hint: "Läuft der Server? Bereits abgerufene Modelle bleiben in der Liste.",
      hintWithList:
        "Läuft der Server? Die Modellliste unten ist von {{when}} und bleibt nutzbar, sobald er antwortet."
    },
    all: {
      subtitle: "Alles im Chat-Menü, über alle Anbieter",
      emptyTitle: "Noch keine Modelle im Chat-Menü",
      emptyBody: "Füge einen Anbieter hinzu und schalte die gewünschten Modelle ein.",
      providerSettings: "Anbietereinstellungen",
      renameHint: "Eingabetaste speichert · Esc bricht ab",
      context: "{{size}} Kontext"
    },
    remove: {
      title: "{{name}} entfernen?",
      models_one:
        "Seine Verbindungseinstellungen werden gelöscht und {{count}} Modell verlässt das Chat-Menü.",
      models_other:
        "Seine Verbindungseinstellungen werden gelöscht und {{count}} Modelle verlassen das Chat-Menü.",
      settingsOnly: "Seine Verbindungseinstellungen werden gelöscht.",
      switch: "Chats wechseln zu {{model}} von {{provider}}.",
      irreversible: "Das lässt sich nicht rückgängig machen.",
      confirm: "Entfernen"
    },
    error: {
      url: "Gib eine Webadresse ein, die mit http:// oder https:// beginnt.",
      port: "Der Port muss zwischen 1 und 65535 liegen. Gespeichert wird erst, wenn die Adresse gültig ist.",
      name: "Gib einen Namen für diesen Anbieter ein."
    },
    setup: {
      found: "Auf {{device}} gefunden",
      plan: "Mit einem Tarif anmelden",
      compatible: "Beliebiger OpenAI-kompatibler Server",
      keys: "Mit API-Schlüssel",
      connect: "Verbinden",
      signIn: "Anmelden…",
      add: "Hinzufügen…",
      addKey: "Schlüssel hinzufügen…",
      answers: "Antwortet auf Port {{port}}",
      showAll_one: "Alle {{count}} Anbieter mit API-Schlüssel…",
      showAll_other: "Alle {{count}} Anbieter mit API-Schlüssel…"
    },
    empty: {
      title: "Verbinde ein Modell, um zu starten",
      subtitle:
        "Eines, das auf {{device}} läuft, ein Abo, das du schon bezahlst, oder ein API-Schlüssel. Weitere kannst du später hinzufügen.",
      store: "API-Schlüssel werden sicher gespeichert ({{store}})."
    },
    offline: {
      title: "Warten auf die Mokun-Engine",
      body: "Anbieter werden von der Engine gespeichert, deshalb braucht diese Seite sie. Sie verbindet sich von selbst neu; deine Schlüssel und Modelle sind sicher.",
      reconnecting: "Verbindet neu…",
      tryNow: "Jetzt versuchen"
    },
    back: "Anbieter",
    announce: {
      keyWorks_one: "{{name}}: Schlüssel funktioniert, {{count}} Modell",
      keyWorks_other: "{{name}}: Schlüssel funktioniert, {{count}} Modelle",
      keyRejected: "{{name}}: gespeicherter Schlüssel wurde abgelehnt",
      reachable_one: "{{name}} antwortet, {{count}} Modell",
      reachable_other: "{{name}} antwortet, {{count}} Modelle",
      removed: "{{name}} entfernt"
    },
    picker: {
      needsKey: "Schlüssel nötig",
      openProvider: "Anbieter öffnen"
    },
    search: {
      limitsTitle: "Modell-Limits",
      limitsSubtitle: "Kontextfenster und maximale Ausgabe pro Modell",
      addTitle: "Anbieter hinzufügen",
      addSubtitle: "Ein Server, ein Abo, ein eigener Endpunkt oder ein API-Schlüssel"
    }
  },
  es: {
    list: {
      label: "Proveedores",
      allModels: "Todos los modelos",
      connected: "Conectados",
      add: "Añadir proveedor",
      inUse: "En uso",
      selected: "seleccionado",
      searchProviders: "Buscar proveedores…"
    },
    kind: {
      apiKey: "Clave de API",
      local: "En {{device}}",
      custom: "Endpoint personalizado",
      plan: "Plan de ChatGPT"
    },
    line: {
      models_one: "{{kind}} · {{count}} modelo",
      models_many: "{{kind}} · {{count}} de modelos",
      models_other: "{{kind}} · {{count}} modelos",
      unreachable: "{{kind}} · inaccesible",
      keyRejected_one: "Clave rechazada · {{count}} modelo en pausa",
      keyRejected_many: "Clave rechazada · {{count}} de modelos en pausa",
      keyRejected_other: "Clave rechazada · {{count}} modelos en pausa",
      keyRejectedBare: "Clave rechazada",
      signInExpired_one: "Inicio de sesión caducado · {{count}} modelo en pausa",
      signInExpired_many: "Inicio de sesión caducado · {{count}} de modelos en pausa",
      signInExpired_other: "Inicio de sesión caducado · {{count}} modelos en pausa",
      signInExpiredBare: "Inicio de sesión caducado",
      needsKey: "Falta la clave de API",
      needsKeyPaused_one: "Falta la clave de API · {{count}} modelo en pausa",
      needsKeyPaused_many: "Falta la clave de API · {{count}} de modelos en pausa",
      needsKeyPaused_other: "Falta la clave de API · {{count}} modelos en pausa",
      notSignedIn: "Sin iniciar sesión",
      chooseModels: "Elige modelos"
    },
    status: {
      keyWorksModels_one: "La clave funciona · {{count}} modelo listado",
      keyWorksModels_many: "La clave funciona · {{count}} de modelos listados",
      keyWorksModels_other: "La clave funciona · {{count}} modelos listados",
      reachableModels_one: "Accesible · {{count}} modelo listado",
      reachableModels_many: "Accesible · {{count}} de modelos listados",
      reachableModels_other: "Accesible · {{count}} modelos listados",
      keyRejected: "Clave rechazada",
      signInExpired: "Inicio de sesión caducado",
      notSetUp: "Aún sin configurar"
    },
    header: { serves: "Atiende este chat", remove: "Quitar…", removeLabel: "Quitar {{name}}" },
    connection: { title: "Conexión", account: "Cuenta" },
    field: { default: "Predeterminado · {{url}}" },
    note: {
      providerOrder:
        "Si se define, las solicitudes van solo a estos hosts, en este orden y sin alternativa."
    },
    key: {
      placeholder: "Pega la clave y pulsa Intro",
      hint: "Pega la clave y pulsa Intro. Mokun la comprueba al instante y la guarda de forma segura ({{store}}).",
      savedIn: "Guardada ({{store}})",
      rejected: "La clave guardada fue rechazada",
      replace: "Reemplazar…",
      replaceKey: "Reemplazar clave…"
    },
    store: {
      windows: "Administrador de credenciales de Windows",
      mac: "Llavero",
      system: "llavero del sistema"
    },
    models: {
      filter: "Filtrar modelos",
      tabMenu: "En el menú del chat · {{count}}",
      tabAll: "Todos · {{count}}",
      inMenu_one: "{{count}} en el menú del chat",
      inMenu_many: "{{count}} en el menú del chat",
      inMenu_other: "{{count}} en el menú del chat",
      searchPlaceholder: "Buscar modelos…",
      matches: "{{shown}} de {{total}} coinciden con «{{query}}»",
      listFrom: "De la lista de {{when}}",
      chooseTitle: "Elige al menos un modelo",
      chooseBody: "{{provider}} aparece en el menú del chat en cuanto hay un modelo activado.",
      pausedTitle_one: "{{count}} modelo en pausa",
      pausedTitle_many: "{{count}} de modelos en pausa",
      pausedTitle_other: "{{count}} modelos en pausa",
      pausedBody_one:
        "Sigue en tu lista y vuelve solo cuando la conexión funcione de nuevo. En el menú del chat aparece atenuado con «Falta clave».",
      pausedBody_many:
        "Siguen en tu lista y vuelven solos cuando la conexión funcione de nuevo. En el menú del chat aparecen atenuados con «Falta clave».",
      pausedBody_other:
        "Siguen en tu lista y vuelven solos cuando la conexión funcione de nuevo. En el menú del chat aparecen atenuados con «Falta clave».",
      needsKeyTitle: "Los modelos aparecen cuando la conexión funciona",
      needsKeyBody: "Después eliges cuáles aparecen en el menú del chat."
    },
    model: {
      paused: "En pausa",
      pausedLabel: "{{model}}, en pausa, falta clave",
      onlyOne: "El único modelo del menú del chat: sigue activado."
    },
    inUseOff: {
      title: "Los chats usan este modelo",
      body: "Si lo desactivas, los chats continúan con {{model}} de {{provider}}. Puedes elegir otro en el menú del chat cuando quieras.",
      keep: "Mantener activado",
      turnOff: "Desactivar y cambiar"
    },
    banner: {
      title: "{{name}} no responde",
      hint: "¿Está en marcha el servidor? Los modelos ya comprobados siguen en la lista.",
      hintWithList:
        "¿Está en marcha el servidor? La lista de modelos de abajo es de {{when}} y se podrá usar en cuanto responda."
    },
    all: {
      subtitle: "Todo lo que hay en el menú del chat, de todos los proveedores",
      emptyTitle: "Aún no hay modelos en el menú del chat",
      emptyBody: "Añade un proveedor y activa los modelos que quieras.",
      providerSettings: "Ajustes del proveedor",
      renameHint: "Intro guarda · Esc cancela",
      context: "{{size}} de contexto"
    },
    remove: {
      title: "¿Quitar {{name}}?",
      models_one:
        "Se eliminan sus ajustes de conexión y su {{count}} modelo sale del menú del chat.",
      models_many:
        "Se eliminan sus ajustes de conexión y sus {{count}} de modelos salen del menú del chat.",
      models_other:
        "Se eliminan sus ajustes de conexión y sus {{count}} modelos salen del menú del chat.",
      settingsOnly: "Se eliminan sus ajustes de conexión.",
      switch: "Los chats pasan a {{model}} de {{provider}}.",
      irreversible: "No se puede deshacer.",
      confirm: "Quitar"
    },
    error: {
      url: "Escribe una dirección web que empiece por http:// o https://.",
      port: "El puerto debe estar entre 1 y 65535. No se guarda nada hasta que la dirección sea válida.",
      name: "Escribe un nombre para este proveedor."
    },
    setup: {
      found: "Encontrados en {{device}}",
      plan: "Inicia sesión con un plan",
      compatible: "Cualquier servidor compatible con OpenAI",
      keys: "Con una clave de API",
      connect: "Conectar",
      signIn: "Iniciar sesión…",
      add: "Añadir…",
      addKey: "Añadir clave…",
      answers: "Responde en el puerto {{port}}",
      showAll_one: "Los {{count}} proveedores con clave de API…",
      showAll_many: "Los {{count}} proveedores con clave de API…",
      showAll_other: "Los {{count}} proveedores con clave de API…"
    },
    empty: {
      title: "Conecta un modelo para empezar",
      subtitle:
        "Uno que se ejecute en {{device}}, un plan que ya pagas o una clave de API. Puedes añadir más después.",
      store: "Las claves de API se guardan de forma segura ({{store}})."
    },
    offline: {
      title: "Esperando al motor de Mokun",
      body: "El motor guarda los proveedores, así que esta página lo necesita. Se reconecta solo; tus claves y modelos están a salvo.",
      reconnecting: "Reconectando…",
      tryNow: "Probar ahora"
    },
    back: "Proveedores",
    announce: {
      keyWorks_one: "{{name}}: la clave funciona, {{count}} modelo",
      keyWorks_many: "{{name}}: la clave funciona, {{count}} de modelos",
      keyWorks_other: "{{name}}: la clave funciona, {{count}} modelos",
      keyRejected: "{{name}}: la clave guardada fue rechazada",
      reachable_one: "{{name}} responde, {{count}} modelo",
      reachable_many: "{{name}} responde, {{count}} de modelos",
      reachable_other: "{{name}} responde, {{count}} modelos",
      removed: "{{name}} quitado"
    },
    picker: {
      needsKey: "Falta clave",
      openProvider: "Abrir proveedor"
    },
    search: {
      limitsTitle: "Límites del modelo",
      limitsSubtitle: "Ventana de contexto y salida máxima por modelo",
      addTitle: "Añadir un proveedor",
      addSubtitle: "Un servidor, un plan, un endpoint personalizado o una clave de API"
    }
  },
  fr: {
    list: {
      label: "Fournisseurs",
      allModels: "Tous les modèles",
      connected: "Connectés",
      add: "Ajouter un fournisseur",
      inUse: "Actif",
      selected: "sélectionné",
      searchProviders: "Rechercher des fournisseurs…"
    },
    kind: {
      apiKey: "Clé d’API",
      local: "Sur {{device}}",
      custom: "Point de terminaison personnalisé",
      plan: "Abonnement ChatGPT"
    },
    line: {
      models_one: "{{kind}} · {{count}} modèle",
      models_many: "{{kind}} · {{count}} de modèles",
      models_other: "{{kind}} · {{count}} modèles",
      unreachable: "{{kind}} · inaccessible",
      keyRejected_one: "Clé refusée · {{count}} modèle en pause",
      keyRejected_many: "Clé refusée · {{count}} de modèles en pause",
      keyRejected_other: "Clé refusée · {{count}} modèles en pause",
      keyRejectedBare: "Clé refusée",
      signInExpired_one: "Connexion expirée · {{count}} modèle en pause",
      signInExpired_many: "Connexion expirée · {{count}} de modèles en pause",
      signInExpired_other: "Connexion expirée · {{count}} modèles en pause",
      signInExpiredBare: "Connexion expirée",
      needsKey: "Clé d’API requise",
      needsKeyPaused_one: "Clé d’API requise · {{count}} modèle en pause",
      needsKeyPaused_many: "Clé d’API requise · {{count}} de modèles en pause",
      needsKeyPaused_other: "Clé d’API requise · {{count}} modèles en pause",
      notSignedIn: "Non connecté",
      chooseModels: "Choisir des modèles"
    },
    status: {
      keyWorksModels_one: "La clé fonctionne · {{count}} modèle listé",
      keyWorksModels_many: "La clé fonctionne · {{count}} de modèles listés",
      keyWorksModels_other: "La clé fonctionne · {{count}} modèles listés",
      reachableModels_one: "Accessible · {{count}} modèle listé",
      reachableModels_many: "Accessible · {{count}} de modèles listés",
      reachableModels_other: "Accessible · {{count}} modèles listés",
      keyRejected: "Clé refusée",
      signInExpired: "Connexion expirée",
      notSetUp: "Pas encore configuré"
    },
    header: { serves: "Sert ce chat", remove: "Supprimer…", removeLabel: "Supprimer {{name}}" },
    connection: { title: "Connexion", account: "Compte" },
    field: { default: "Par défaut · {{url}}" },
    note: {
      providerOrder:
        "Si défini, les requêtes vont uniquement à ces hôtes, dans cet ordre, sans repli."
    },
    key: {
      placeholder: "Collez la clé et appuyez sur Entrée",
      hint: "Collez la clé et appuyez sur Entrée. Mokun la vérifie aussitôt et la stocke en sécurité ({{store}}).",
      savedIn: "Enregistrée ({{store}})",
      rejected: "La clé enregistrée a été refusée",
      replace: "Remplacer…",
      replaceKey: "Remplacer la clé…"
    },
    store: {
      windows: "Gestionnaire d’identifiants Windows",
      mac: "Trousseau",
      system: "trousseau système"
    },
    models: {
      filter: "Filtrer les modèles",
      tabMenu: "Dans le menu du chat · {{count}}",
      tabAll: "Tous · {{count}}",
      inMenu_one: "{{count}} dans le menu du chat",
      inMenu_many: "{{count}} dans le menu du chat",
      inMenu_other: "{{count}} dans le menu du chat",
      searchPlaceholder: "Rechercher des modèles…",
      matches: "{{shown}} sur {{total}} correspondent à « {{query}} »",
      listFrom: "D’après la liste de {{when}}",
      chooseTitle: "Choisissez au moins un modèle",
      chooseBody: "{{provider}} apparaît dans le menu du chat dès qu’un modèle est activé.",
      pausedTitle_one: "{{count}} modèle en pause",
      pausedTitle_many: "{{count}} de modèles en pause",
      pausedTitle_other: "{{count}} modèles en pause",
      pausedBody_one:
        "Il reste dans votre liste et revient tout seul dès que la connexion refonctionne. Dans le menu du chat, il apparaît grisé avec « Clé requise ».",
      pausedBody_many:
        "Ils restent dans votre liste et reviennent tout seuls dès que la connexion refonctionne. Dans le menu du chat, ils apparaissent grisés avec « Clé requise ».",
      pausedBody_other:
        "Ils restent dans votre liste et reviennent tout seuls dès que la connexion refonctionne. Dans le menu du chat, ils apparaissent grisés avec « Clé requise ».",
      needsKeyTitle: "Les modèles apparaissent une fois la connexion établie",
      needsKeyBody: "Vous choisissez ensuite lesquels s’affichent dans le menu du chat."
    },
    model: {
      paused: "En pause",
      pausedLabel: "{{model}}, en pause, clé requise",
      onlyOne: "Le seul modèle du menu du chat : il reste activé."
    },
    inUseOff: {
      title: "Les chats utilisent ce modèle",
      body: "Si vous le désactivez, les chats continuent avec {{model}} de {{provider}}. Vous pouvez en choisir un autre à tout moment dans le menu du chat.",
      keep: "Laisser activé",
      turnOff: "Désactiver et basculer"
    },
    banner: {
      title: "{{name}} ne répond pas",
      hint: "Le serveur est-il lancé ? Les modèles déjà vérifiés restent dans la liste.",
      hintWithList:
        "Le serveur est-il lancé ? La liste de modèles ci-dessous date de {{when}} et reste utilisable dès qu’il répond."
    },
    all: {
      subtitle: "Tout ce qui est dans le menu du chat, tous fournisseurs confondus",
      emptyTitle: "Aucun modèle dans le menu du chat",
      emptyBody: "Ajoutez un fournisseur et activez les modèles voulus.",
      providerSettings: "Paramètres du fournisseur",
      renameHint: "Entrée enregistre · Échap annule",
      context: "{{size}} de contexte"
    },
    remove: {
      title: "Supprimer {{name}} ?",
      models_one:
        "Ses paramètres de connexion sont supprimés et son {{count}} modèle quitte le menu du chat.",
      models_many:
        "Ses paramètres de connexion sont supprimés et ses {{count}} de modèles quittent le menu du chat.",
      models_other:
        "Ses paramètres de connexion sont supprimés et ses {{count}} modèles quittent le menu du chat.",
      settingsOnly: "Ses paramètres de connexion sont supprimés.",
      switch: "Les chats passent à {{model}} de {{provider}}.",
      irreversible: "Cette action est irréversible.",
      confirm: "Supprimer"
    },
    error: {
      url: "Saisissez une adresse web commençant par http:// ou https://.",
      port: "Le port doit être compris entre 1 et 65535. Rien n’est enregistré tant que l’adresse n’est pas valide.",
      name: "Saisissez un nom pour ce fournisseur."
    },
    setup: {
      found: "Trouvés sur {{device}}",
      plan: "Se connecter avec un abonnement",
      compatible: "Tout serveur compatible OpenAI",
      keys: "Avec une clé d’API",
      connect: "Connecter",
      signIn: "Se connecter…",
      add: "Ajouter…",
      addKey: "Ajouter une clé…",
      answers: "Répond sur le port {{port}}",
      showAll_one: "Les {{count}} fournisseurs avec clé d’API…",
      showAll_many: "Les {{count}} fournisseurs avec clé d’API…",
      showAll_other: "Les {{count}} fournisseurs avec clé d’API…"
    },
    empty: {
      title: "Connectez un modèle pour commencer",
      subtitle:
        "Un modèle qui tourne sur {{device}}, un abonnement que vous payez déjà ou une clé d’API. Vous pourrez en ajouter d’autres plus tard.",
      store: "Les clés d’API sont stockées en sécurité ({{store}})."
    },
    offline: {
      title: "En attente du moteur de Mokun",
      body: "Les fournisseurs sont stockés par le moteur, cette page en a donc besoin. Il se reconnecte tout seul ; vos clés et vos modèles sont en sécurité.",
      reconnecting: "Reconnexion…",
      tryNow: "Réessayer maintenant"
    },
    back: "Fournisseurs",
    announce: {
      keyWorks_one: "{{name}} : la clé fonctionne, {{count}} modèle",
      keyWorks_many: "{{name}} : la clé fonctionne, {{count}} de modèles",
      keyWorks_other: "{{name}} : la clé fonctionne, {{count}} modèles",
      keyRejected: "{{name}} : la clé enregistrée a été refusée",
      reachable_one: "{{name}} répond, {{count}} modèle",
      reachable_many: "{{name}} répond, {{count}} de modèles",
      reachable_other: "{{name}} répond, {{count}} modèles",
      removed: "{{name}} supprimé"
    },
    picker: {
      needsKey: "Clé requise",
      openProvider: "Ouvrir le fournisseur"
    },
    search: {
      limitsTitle: "Limites du modèle",
      limitsSubtitle: "Fenêtre de contexte et sortie maximale par modèle",
      addTitle: "Ajouter un fournisseur",
      addSubtitle:
        "Un serveur, un abonnement, un point de terminaison personnalisé ou une clé d’API"
    }
  },
  ja: {
    list: {
      label: "プロバイダ",
      allModels: "すべてのモデル",
      connected: "接続済み",
      add: "プロバイダを追加",
      inUse: "使用中",
      selected: "選択中",
      searchProviders: "プロバイダを検索…"
    },
    kind: {
      apiKey: "API キー",
      local: "ローカル（{{device}}）",
      custom: "カスタムエンドポイント",
      plan: "ChatGPT プラン"
    },
    line: {
      models_other: "{{kind}} · {{count}} 個のモデル",
      unreachable: "{{kind}} · 応答なし",
      keyRejected_other: "キーが拒否されました · {{count}} 個のモデルが一時停止中",
      keyRejectedBare: "キーが拒否されました",
      signInExpired_other: "サインインの期限切れ · {{count}} 個のモデルが一時停止中",
      signInExpiredBare: "サインインの期限切れ",
      needsKey: "API キーが必要",
      needsKeyPaused_other: "API キーが必要 · {{count}} 個のモデルが一時停止中",
      notSignedIn: "未サインイン",
      chooseModels: "モデルを選択"
    },
    status: {
      keyWorksModels_other: "キーは有効 · {{count}} 個のモデルを取得",
      reachableModels_other: "接続可能 · {{count}} 個のモデルを取得",
      keyRejected: "キーが拒否されました",
      signInExpired: "サインインの期限切れ",
      notSetUp: "未設定"
    },
    header: { serves: "このチャットで使用中", remove: "削除…", removeLabel: "{{name}} を削除" },
    connection: { title: "接続", account: "アカウント" },
    field: { default: "デフォルト · {{url}}" },
    note: {
      providerOrder:
        "設定すると、リクエストはこれらのホストにのみ、この順序で送られ、フォールバックはありません。"
    },
    key: {
      placeholder: "キーを貼り付けて Enter キーを押す",
      hint: "キーを貼り付けて Enter キーを押してください。Mokun がすぐに確認し、安全に保存します（{{store}}）。",
      savedIn: "保存済み（{{store}}）",
      rejected: "保存済みのキーが拒否されました",
      replace: "置き換え…",
      replaceKey: "キーを置き換え…"
    },
    store: {
      windows: "Windows 資格情報マネージャー",
      mac: "キーチェーン",
      system: "システムのキーリング"
    },
    models: {
      filter: "モデルを絞り込む",
      tabMenu: "チャットメニュー · {{count}}",
      tabAll: "すべて · {{count}}",
      inMenu_other: "チャットメニューに {{count}} 個",
      searchPlaceholder: "モデルを検索…",
      matches: "「{{query}}」に一致：{{total}} 件中 {{shown}} 件",
      listFrom: "{{when}}の一覧より",
      chooseTitle: "モデルを 1 つ以上選択してください",
      chooseBody: "モデルを 1 つオンにすると、{{provider}} がチャットメニューに表示されます。",
      pausedTitle_other: "{{count}} 個のモデルが一時停止中",
      pausedBody_other:
        "モデルは一覧に残り、接続が回復すると自動的に戻ります。チャットメニューでは「キーが必要」とグレー表示されます。",
      needsKeyTitle: "接続できるとモデルが表示されます",
      needsKeyBody: "その後、チャットメニューに表示するモデルを選びます。"
    },
    model: {
      paused: "一時停止中",
      pausedLabel: "{{model}}、一時停止中、キーが必要",
      onlyOne: "チャットメニュー唯一のモデルです。オンのままになります。"
    },
    inUseOff: {
      title: "チャットはこのモデルで実行中です",
      body: "オフにすると、チャットは {{provider}} の {{model}} で続行します。チャットメニューからいつでも別のモデルを選べます。",
      keep: "オンのままにする",
      turnOff: "オフにして切り替える"
    },
    banner: {
      title: "{{name}} から応答がありません",
      hint: "サーバは起動していますか？確認済みのモデルは一覧に残ります。",
      hintWithList:
        "サーバは起動していますか？下のモデル一覧は {{when}} のもので、応答すればそのまま使えます。"
    },
    all: {
      subtitle: "チャットメニューにあるすべてのモデル（プロバイダ横断）",
      emptyTitle: "チャットメニューにモデルがありません",
      emptyBody: "プロバイダを追加し、使いたいモデルをオンにしてください。",
      providerSettings: "プロバイダの設定",
      renameHint: "Enter で保存 · Esc で取り消し",
      context: "コンテキスト {{size}}"
    },
    remove: {
      title: "{{name}} を削除しますか？",
      models_other: "接続設定が削除され、{{count}} 個のモデルがチャットメニューから外れます。",
      settingsOnly: "接続設定が削除されます。",
      switch: "チャットは {{provider}} の {{model}} に切り替わります。",
      irreversible: "この操作は取り消せません。",
      confirm: "削除"
    },
    error: {
      url: "http:// または https:// で始まる Web アドレスを入力してください。",
      port: "ポートは 1 〜 65535 の範囲で指定してください。アドレスが有効になるまで保存されません。",
      name: "このプロバイダの名前を入力してください。"
    },
    setup: {
      found: "{{device}}で見つかったもの",
      plan: "プランでサインイン",
      compatible: "OpenAI 互換サーバ",
      keys: "API キーで接続",
      connect: "接続",
      signIn: "サインイン…",
      add: "追加…",
      addKey: "キーを追加…",
      answers: "ポート {{port}} で応答",
      showAll_other: "API キーで使える {{count}} 件のプロバイダをすべて表示…"
    },
    empty: {
      title: "モデルを接続して始めましょう",
      subtitle:
        "{{device}}で動作しているモデル、すでに契約しているプラン、または API キーのいずれかを使えます。あとから追加することもできます。",
      store: "API キーは安全に保存されます（{{store}}）。"
    },
    offline: {
      title: "Mokun のエンジンを待っています",
      body: "プロバイダはエンジンが保存しているため、このページにはエンジンが必要です。自動的に再接続します。キーとモデルは安全です。",
      reconnecting: "再接続中…",
      tryNow: "今すぐ再試行"
    },
    back: "プロバイダ",
    announce: {
      keyWorks_other: "{{name}}：キーは有効です。{{count}} 個のモデル",
      keyRejected: "{{name}}：保存済みのキーが拒否されました",
      reachable_other: "{{name}} が応答しました。{{count}} 個のモデル",
      removed: "{{name}} を削除しました"
    },
    picker: {
      needsKey: "キーが必要",
      openProvider: "プロバイダを開く"
    },
    search: {
      limitsTitle: "モデルの上限",
      limitsSubtitle: "モデルごとのコンテキストウインドウと最大出力",
      addTitle: "プロバイダを追加",
      addSubtitle: "サーバ、プラン、カスタムエンドポイント、API キー"
    }
  },
  "zh-Hans": {
    list: {
      label: "提供商",
      allModels: "全部模型",
      connected: "已连接",
      add: "添加提供商",
      inUse: "使用中",
      selected: "已选中",
      searchProviders: "搜索提供商…"
    },
    kind: {
      apiKey: "API 密钥",
      local: "在{{device}}上",
      custom: "自定义端点",
      plan: "ChatGPT 套餐"
    },
    line: {
      models_other: "{{kind}} · {{count}} 个模型",
      unreachable: "{{kind}} · 无法访问",
      keyRejected_other: "密钥被拒绝 · {{count}} 个模型已暂停",
      keyRejectedBare: "密钥被拒绝",
      signInExpired_other: "登录已过期 · {{count}} 个模型已暂停",
      signInExpiredBare: "登录已过期",
      needsKey: "需要 API 密钥",
      needsKeyPaused_other: "需要 API 密钥 · {{count}} 个模型已暂停",
      notSignedIn: "未登录",
      chooseModels: "选择模型"
    },
    status: {
      keyWorksModels_other: "密钥有效 · 已列出 {{count}} 个模型",
      reachableModels_other: "可访问 · 已列出 {{count}} 个模型",
      keyRejected: "密钥被拒绝",
      signInExpired: "登录已过期",
      notSetUp: "尚未设置"
    },
    header: { serves: "正在为此聊天提供服务", remove: "移除…", removeLabel: "移除 {{name}}" },
    connection: { title: "连接", account: "账户" },
    field: { default: "默认 · {{url}}" },
    note: { providerOrder: "设置后，请求只发往这些主机，按此顺序，不会回退。" },
    key: {
      placeholder: "粘贴密钥并按 Enter 键",
      hint: "粘贴密钥并按 Enter 键。Mokun 会立即检查，并安全保存（{{store}}）。",
      savedIn: "已保存（{{store}}）",
      rejected: "已保存的密钥被拒绝",
      replace: "替换…",
      replaceKey: "替换密钥…"
    },
    store: {
      windows: "Windows 凭据管理器",
      mac: "钥匙串",
      system: "系统密钥环"
    },
    models: {
      filter: "筛选模型",
      tabMenu: "聊天菜单 · {{count}}",
      tabAll: "全部 · {{count}}",
      inMenu_other: "聊天菜单中 {{count}} 个",
      searchPlaceholder: "搜索模型…",
      matches: "{{total}} 个中有 {{shown}} 个匹配“{{query}}”",
      listFrom: "来自{{when}}的列表",
      chooseTitle: "至少选择一个模型",
      chooseBody: "打开一个模型后，{{provider}} 就会出现在聊天菜单中。",
      pausedTitle_other: "{{count}} 个模型已暂停",
      pausedBody_other:
        "模型会保留在列表中，连接恢复后自动回来。在聊天菜单中会显示为灰色，并标注“需要密钥”。",
      needsKeyTitle: "连接正常后才会显示模型",
      needsKeyBody: "之后你可以选择哪些模型出现在聊天菜单中。"
    },
    model: {
      paused: "已暂停",
      pausedLabel: "{{model}}，已暂停，需要密钥",
      onlyOne: "聊天菜单中仅有的模型，保持开启。"
    },
    inUseOff: {
      title: "聊天正在使用此模型",
      body: "关闭后，聊天将改用 {{provider}} 的 {{model}} 继续。你随时可以在聊天菜单中选择其他模型。",
      keep: "保持开启",
      turnOff: "关闭并切换"
    },
    banner: {
      title: "{{name}} 没有响应",
      hint: "服务器在运行吗？已检查过的模型会保留在列表中。",
      hintWithList: "服务器在运行吗？下方的模型列表来自{{when}}，待它响应后仍可使用。"
    },
    all: {
      subtitle: "聊天菜单中的所有模型，跨提供商",
      emptyTitle: "聊天菜单中还没有模型",
      emptyBody: "添加提供商，并打开你想用的模型。",
      providerSettings: "提供商设置",
      renameHint: "Enter 保存 · Esc 取消",
      context: "{{size}} 上下文"
    },
    remove: {
      title: "移除 {{name}}？",
      models_other: "它的连接设置将被删除，{{count}} 个模型也会离开聊天菜单。",
      settingsOnly: "它的连接设置将被删除。",
      switch: "聊天将切换到 {{provider}} 的 {{model}}。",
      irreversible: "此操作无法撤销。",
      confirm: "移除"
    },
    error: {
      url: "请输入以 http:// 或 https:// 开头的网址。",
      port: "端口必须介于 1 和 65535 之间。地址有效之前不会保存任何内容。",
      name: "请输入此提供商的名称。"
    },
    setup: {
      found: "在{{device}}上发现",
      plan: "使用套餐登录",
      compatible: "任何兼容 OpenAI 的服务器",
      keys: "使用 API 密钥",
      connect: "连接",
      signIn: "登录…",
      add: "添加…",
      addKey: "添加密钥…",
      answers: "在端口 {{port}} 上响应",
      showAll_other: "全部 {{count}} 个使用 API 密钥的提供商…"
    },
    empty: {
      title: "连接一个模型即可开始",
      subtitle: "可以是在{{device}}上运行的模型、你已订阅的套餐，或 API 密钥。之后还可以添加更多。",
      store: "API 密钥会安全保存（{{store}}）。"
    },
    offline: {
      title: "正在等待 Mokun 的引擎",
      body: "提供商由引擎保存，所以此页面需要它。它会自动重新连接，你的密钥和模型都是安全的。",
      reconnecting: "正在重新连接…",
      tryNow: "立即重试"
    },
    back: "提供商",
    announce: {
      keyWorks_other: "{{name}}：密钥有效，{{count}} 个模型",
      keyRejected: "{{name}}：已保存的密钥被拒绝",
      reachable_other: "{{name}} 已响应，{{count}} 个模型",
      removed: "已移除 {{name}}"
    },
    picker: {
      needsKey: "需要密钥",
      openProvider: "打开提供商"
    },
    search: {
      limitsTitle: "模型上限",
      limitsSubtitle: "每个模型的上下文窗口和最大输出",
      addTitle: "添加提供商",
      addSubtitle: "服务器、套餐、自定义端点或 API 密钥"
    }
  }
};
