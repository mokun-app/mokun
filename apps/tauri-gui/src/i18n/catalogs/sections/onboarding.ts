import type { SectionCatalogs } from "../section.js";

/**
 * First-run onboarding (seven steps). The answer-style and "About you" controls
 * of steps 5 and 6 live in `personalization.ts`, shared with Settings.
 */
const en = {
  progress: "Step {{step}} of {{total}}",
  starting: "Mokun is starting up — this takes a moment.",
  startFailed: "Mokun could not start. You can set this up later in Settings.",
  retry: "Try again",
  skipSetup: "Skip setup",
  skipStep: "Skip for now",
  back: "Back",
  continue: "Continue",
  welcome: {
    title: "Welcome to Mokun",
    subtitle:
      "A coding, chat and design companion that runs on {{device}}. Two minutes to set it up the way you like. Every step can wait until later.",
    getStarted: "Get started",
    privacy: "Your chats, files and memory stay on {{device}}."
  },
  model: {
    title: "Choose who does the thinking",
    subtitle:
      "A model on {{device}} keeps everything private. A cloud model is faster on hard tasks. You can switch any time in the composer.",
    local: "On {{device}}",
    cloud: "In the cloud",
    allProviders: "All providers",
    showAll: "Show all providers",
    showFewer: "Show fewer",
    loadFailed: "Providers could not be loaded.",
    keyStore: "Keys are stored in {{store}}, never in a file.",
    status: {
      checking: "Looking for model servers…",
      running: "Running",
      context: "{{count}}k context",
      loadModel: "Running, load a model in {{name}}",
      notRunning: "Not running"
    },
    checkAgain: "Check again",
    howToInstall: "How to install",
    use: "Use",
    inUse: "In use",
    custom: {
      name: "OpenAI-compatible server",
      detail: "Any server with an OpenAI-compatible API — on {{device}}, your network or hosted",
      add: "Add",
      title: "Add an OpenAI-compatible server",
      nameLabel: "Name (optional)",
      urlInvalid: "Enter a full address that starts with http:// or https://."
    },
    useFailed: "Could not switch to this server.",
    addKey: "Add key",
    changeKey: "Change key",
    keySaved: "Key saved",
    signIn: "Sign in",
    modal: {
      title: "Connect {{name}}",
      getKey: "Get API key",
      fetch: "Fetch models",
      fetching: "Fetching models…",
      noModels: "This key returned no models.",
      modelsTitle: "Models to use",
      filter: "Filter models",
      save: "Save",
      saving: "Saving…",
      cancel: "Cancel"
    }
  },
  connectors: {
    title: "Connect the apps you work in",
    subtitle:
      "One click opens the app’s own sign-in in your browser. Mokun only gets what you approve there, and asks before it changes anything.",
    search: "Search connectors",
    none: "No connector matches your search.",
    loading: "Loading connectors…",
    loadFailed: "Connectors could not be loaded.",
    elseTitle: "Something else?",
    elseText: "Add any other MCP server from its config — later too, in {{where}}."
  },
  tools: {
    title: "Turn off tools you rarely need",
    subtitle:
      "With every message, Mokun tells the model how each of its tools works. These are the largest. Turning off one you rarely need makes every message shorter, so answers start sooner, most of all with a model on {{device}}. Nothing is lost: the first time a chat needs it, Mokun fetches it, which takes a moment longer once.",
    footnote: "Turn single tools on or off any time in {{where}}.",
    summaries: {
      word: "Write Word documents",
      spreadsheets: "Build Excel workbooks",
      presentations: "Make PowerPoint slide decks",
      officeEdits: "Change Word, Excel and PowerPoint files you already have",
      whiteboards: "Sketch diagrams and boards to arrange ideas on",
      browser: "Open websites in the browser pane and click through them"
    }
  },
  style: {
    title: "How should Mokun answer?",
    subtitle:
      "Pick a length and a tone. The preview shows the same answer. This adds to Mokun’s own instructions; it never replaces them."
  },
  about: {
    title: "Tell Mokun about you",
    subtitle:
      "Optional. Mokun reads this in every chat, on top of its own instructions. Change it any time in {{where}}."
  },
  ready: {
    title: "You’re all set",
    subtitle: "Here is what Mokun will use. Everything can be changed later.",
    model: "Model",
    connectors: "Connectors",
    tools: "Tools",
    toolsAllOn: "All on",
    toolsOff_one: "{{count}} off — fetched when a chat needs it",
    toolsOff_other: "{{count}} off — fetched when a chat needs them",
    style: "Answer style",
    about: "About you",
    modelNone: "No model yet — add one to start",
    titleNoModel: "Almost ready",
    subtitleNoModel: "Mokun needs a model to answer. Add one now, or open Mokun and add it later.",
    addModel: "Add a model",
    styleDefault: "Default",
    connectorsNone: "None yet",
    connectorsMore: "{{names}} +{{extra}}",
    aboutNone: "Nothing added",
    aboutSome: "Added",
    memoryOn: "memory on",
    change: "Change",
    tryTitle: "Try one to start",
    tryCode: "Open a project and explain how it is put together",
    tryChat: "Plan a weekend trip to Lisbon with a rough budget",
    tryDesign: "A landing page for my side project, in three variants",
    brought: "Brought along",
    broughtText: "{{items}} from {{app}}",
    broughtLearning_one: "still learning from {{count}} chat",
    broughtLearning_other: "still learning from {{count}} chats",
    open: "Open Mokun"
  }
} as const;

export const onboarding: SectionCatalogs<typeof en> = {
  en,
  de: {
    progress: "Schritt {{step}} von {{total}}",
    starting: "Mokun startet – das dauert einen Moment.",
    startFailed:
      "Mokun konnte nicht starten. Du kannst das später in den Einstellungen einrichten.",
    retry: "Erneut versuchen",
    skipSetup: "Einrichtung überspringen",
    skipStep: "Vorerst überspringen",
    back: "Zurück",
    continue: "Weiter",
    welcome: {
      title: "Willkommen bei Mokun",
      subtitle:
        "Ein Begleiter für Code, Chat und Design, der auf {{device}} läuft. In zwei Minuten ist alles so eingerichtet, wie du es magst. Jeder Schritt kann auch warten.",
      getStarted: "Los geht’s",
      privacy: "Deine Chats, Dateien und Erinnerungen bleiben auf {{device}}."
    },
    model: {
      title: "Wähle, wer das Denken übernimmt",
      subtitle:
        "Ein Modell auf {{device}} hält alles privat. Ein Cloud-Modell ist bei schweren Aufgaben schneller. Du kannst jederzeit im Eingabefeld wechseln.",
      local: "Auf {{device}}",
      cloud: "In der Cloud",
      allProviders: "Alle Anbieter",
      showAll: "Alle Anbieter anzeigen",
      showFewer: "Weniger anzeigen",
      loadFailed: "Die Anbieter konnten nicht geladen werden.",
      keyStore: "Schlüssel liegen in {{store}}, nie in einer Datei.",
      status: {
        checking: "Suche nach Modellservern…",
        running: "Läuft",
        context: "{{count}}k Kontext",
        loadModel: "Läuft, lade ein Modell in {{name}}",
        notRunning: "Läuft nicht"
      },
      checkAgain: "Erneut prüfen",
      howToInstall: "So installierst du es",
      use: "Verwenden",
      inUse: "In Verwendung",
      custom: {
        name: "OpenAI-kompatibler Server",
        detail:
          "Jeder Server mit OpenAI-kompatibler API – auf {{device}}, in deinem Netzwerk oder gehostet",
        add: "Hinzufügen",
        title: "OpenAI-kompatiblen Server hinzufügen",
        nameLabel: "Name (optional)",
        urlInvalid: "Gib eine vollständige Adresse ein, die mit http:// oder https:// beginnt."
      },
      useFailed: "Zu diesem Server konnte nicht gewechselt werden.",
      addKey: "Schlüssel hinzufügen",
      changeKey: "Schlüssel ändern",
      keySaved: "Schlüssel gespeichert",
      signIn: "Anmelden",
      modal: {
        title: "{{name}} verbinden",
        getKey: "API-Schlüssel besorgen",
        fetch: "Modelle abrufen",
        fetching: "Modelle werden abgerufen…",
        noModels: "Mit diesem Schlüssel wurden keine Modelle zurückgegeben.",
        modelsTitle: "Zu verwendende Modelle",
        filter: "Modelle filtern",
        save: "Speichern",
        saving: "Wird gespeichert…",
        cancel: "Abbrechen"
      }
    },
    connectors: {
      title: "Verbinde die Apps, in denen du arbeitest",
      subtitle:
        "Ein Klick öffnet die Anmeldung der App in deinem Browser. Mokun bekommt nur, was du dort freigibst, und fragt nach, bevor es etwas ändert.",
      search: "Connectors durchsuchen",
      none: "Kein Connector passt zu deiner Suche.",
      loading: "Connectors werden geladen…",
      loadFailed: "Die Connectors konnten nicht geladen werden.",
      elseTitle: "Noch etwas anderes?",
      elseText:
        "Füge jeden anderen MCP-Server über seine Konfiguration hinzu – auch später unter {{where}}."
    },
    tools: {
      title: "Schalte Tools aus, die du selten brauchst",
      subtitle:
        "Mit jeder Nachricht erklärt Mokun dem Modell, wie jedes seiner Tools funktioniert. Diese hier sind die größten. Schaltest du eines aus, das du selten brauchst, wird jede Nachricht kürzer und Antworten beginnen früher – vor allem mit einem Modell auf {{device}}. Dabei geht nichts verloren: Braucht ein Chat das Tool zum ersten Mal, holt Mokun es dazu. Das dauert dann einmalig etwas länger.",
      footnote: "Einzelne Tools schaltest du jederzeit in {{where}} ein oder aus.",
      summaries: {
        word: "Word-Dokumente schreiben",
        spreadsheets: "Excel-Arbeitsmappen erstellen",
        presentations: "PowerPoint-Präsentationen erstellen",
        officeEdits: "Vorhandene Word-, Excel- und PowerPoint-Dateien ändern",
        whiteboards: "Diagramme und Boards skizzieren, um Ideen zu ordnen",
        browser: "Websites im Browser-Bereich öffnen und durchklicken"
      }
    },
    style: {
      title: "Wie soll Mokun antworten?",
      subtitle:
        "Wähle eine Länge und einen Ton. Die Vorschau zeigt jeweils dieselbe Antwort. Das ergänzt Mokuns eigene Anweisungen und ersetzt sie nie."
    },
    about: {
      title: "Erzähle Mokun von dir",
      subtitle:
        "Optional. Mokun liest das in jedem Chat, zusätzlich zu seinen eigenen Anweisungen. Ändern kannst du es jederzeit unter {{where}}."
    },
    ready: {
      title: "Alles bereit",
      subtitle: "Das wird Mokun verwenden. Alles lässt sich später ändern.",
      model: "Modell",
      connectors: "Connectors",
      tools: "Tools",
      toolsAllOn: "Alle an",
      toolsOff_one: "{{count}} aus – wird geholt, wenn ein Chat es braucht",
      toolsOff_other: "{{count}} aus – werden geholt, wenn ein Chat sie braucht",
      style: "Antwortstil",
      about: "Über dich",
      modelNone: "Noch kein Modell – füge eins hinzu, um zu starten",
      titleNoModel: "Fast fertig",
      subtitleNoModel:
        "Mokun braucht ein Modell, um zu antworten. Füge jetzt eins hinzu oder öffne Mokun und füge es später hinzu.",
      addModel: "Modell hinzufügen",
      styleDefault: "Standard",
      connectorsNone: "Noch keine",
      connectorsMore: "{{names}} +{{extra}}",
      aboutNone: "Nichts hinzugefügt",
      aboutSome: "Hinzugefügt",
      memoryOn: "Erinnerungen an",
      change: "Ändern",
      tryTitle: "Probiere eins zum Start aus",
      tryCode: "Öffne ein Projekt und erkläre, wie es aufgebaut ist",
      tryChat: "Plane einen Wochenendtrip nach Lissabon mit grobem Budget",
      tryDesign: "Eine Landingpage für mein Nebenprojekt, in drei Varianten",
      brought: "Mitgebracht",
      broughtText: "{{items}} aus {{app}}",
      broughtLearning_one: "lernt noch aus {{count}} Chat",
      broughtLearning_other: "lernt noch aus {{count}} Chats",
      open: "Mokun öffnen"
    }
  },
  es: {
    progress: "Paso {{step}} de {{total}}",
    starting: "Mokun se está iniciando; tarda un momento.",
    startFailed: "Mokun no pudo iniciarse. Puedes configurarlo más tarde en Ajustes.",
    retry: "Reintentar",
    skipSetup: "Omitir configuración",
    skipStep: "Omitir por ahora",
    back: "Atrás",
    continue: "Continuar",
    welcome: {
      title: "Te damos la bienvenida a Mokun",
      subtitle:
        "Un compañero de código, chat y diseño que funciona en {{device}}. En dos minutos lo dejas como te gusta. Cada paso puede esperar.",
      getStarted: "Empezar",
      privacy: "Tus chats, archivos y recuerdos se quedan en {{device}}."
    },
    model: {
      title: "Elige quién se encarga de pensar",
      subtitle:
        "Un modelo en {{device}} mantiene todo en privado. Un modelo en la nube es más rápido en tareas difíciles. Puedes cambiar cuando quieras desde el campo de mensaje.",
      local: "En {{device}}",
      cloud: "En la nube",
      allProviders: "Todos los proveedores",
      showAll: "Mostrar todos los proveedores",
      showFewer: "Mostrar menos",
      loadFailed: "No se pudieron cargar los proveedores.",
      keyStore: "Las claves se guardan en {{store}}, nunca en un archivo.",
      status: {
        checking: "Comprobando…",
        running: "En ejecución",
        context: "{{count}}k de contexto",
        loadModel: "En ejecución, carga un modelo en {{name}}",
        notRunning: "No está en ejecución"
      },
      checkAgain: "Comprobar de nuevo",
      howToInstall: "Cómo instalarlo",
      use: "Usar",
      inUse: "En uso",
      custom: {
        name: "Servidor compatible con OpenAI",
        detail:
          "Cualquier servidor con una API compatible con OpenAI: en {{device}}, en tu red o alojado",
        add: "Añadir",
        title: "Añadir un servidor compatible con OpenAI",
        nameLabel: "Nombre (opcional)",
        urlInvalid: "Introduce una dirección completa que empiece por http:// o https://."
      },
      useFailed: "No se pudo cambiar a este servidor.",
      addKey: "Añadir clave",
      changeKey: "Cambiar clave",
      keySaved: "Clave guardada",
      signIn: "Iniciar sesión",
      modal: {
        title: "Conectar {{name}}",
        getKey: "Obtener una clave",
        fetch: "Obtener modelos",
        fetching: "Obteniendo modelos…",
        noModels: "Esta clave no devolvió ningún modelo.",
        modelsTitle: "Modelos que usar",
        filter: "Filtrar modelos",
        save: "Guardar",
        saving: "Guardando…",
        cancel: "Cancelar"
      }
    },
    connectors: {
      title: "Conecta las apps con las que trabajas",
      subtitle:
        "Un clic abre el inicio de sesión de la propia app en tu navegador. Mokun solo recibe lo que apruebes allí y pregunta antes de cambiar nada.",
      search: "Buscar conectores",
      none: "Ningún conector coincide con tu búsqueda.",
      loading: "Cargando conectores…",
      loadFailed: "No se pudieron cargar los conectores.",
      elseTitle: "¿Algo distinto?",
      elseText:
        "Añade cualquier otro servidor MCP a partir de su configuración, también más adelante, en {{where}}."
    },
    tools: {
      title: "Desactiva las herramientas que casi no usas",
      subtitle:
        "Con cada mensaje, Mokun le explica al modelo cómo funciona cada una de sus herramientas. Estas son las más grandes. Si desactivas una que casi no usas, cada mensaje es más corto y las respuestas empiezan antes, sobre todo con un modelo en {{device}}. No pierdes nada: la primera vez que un chat la necesita, Mokun la trae, y esa vez tarda un poco más.",
      footnote: "Activa o desactiva herramientas sueltas cuando quieras en {{where}}.",
      summaries: {
        word: "Escribir documentos de Word",
        spreadsheets: "Crear libros de Excel",
        presentations: "Crear presentaciones de PowerPoint",
        officeEdits: "Cambiar archivos de Word, Excel y PowerPoint que ya tienes",
        whiteboards: "Esbozar diagramas y tableros para ordenar ideas",
        browser: "Abrir sitios web en el panel del navegador y recorrerlos"
      }
    },
    style: {
      title: "¿Cómo debería responder Mokun?",
      subtitle:
        "Elige una extensión y un tono. La vista previa muestra siempre la misma respuesta. Esto se suma a las instrucciones propias de Mokun y nunca las sustituye."
    },
    about: {
      title: "Cuéntale a Mokun sobre ti",
      subtitle:
        "Opcional. Mokun lo lee en cada chat, además de sus propias instrucciones. Puedes cambiarlo cuando quieras en {{where}}."
    },
    ready: {
      title: "Todo listo",
      subtitle: "Esto es lo que usará Mokun. Todo se puede cambiar más adelante.",
      model: "Modelo",
      connectors: "Conectores",
      tools: "Herramientas",
      toolsAllOn: "Todas activadas",
      toolsOff_one: "{{count}} desactivada: se trae cuando un chat la necesita",
      toolsOff_other: "{{count}} desactivadas: se traen cuando un chat las necesita",
      toolsOff_many: "{{count}} de desactivadas: se traen cuando un chat las necesita",
      style: "Estilo de respuesta",
      about: "Sobre ti",
      modelNone: "Aún no hay modelo: añade uno para empezar",
      titleNoModel: "Casi listo",
      subtitleNoModel:
        "Mokun necesita un modelo para responder. Añade uno ahora o abre Mokun y hazlo más tarde.",
      addModel: "Añadir un modelo",
      styleDefault: "Predeterminado",
      connectorsNone: "Ninguno todavía",
      connectorsMore: "{{names}} +{{extra}}",
      aboutNone: "Sin añadir",
      aboutSome: "Añadido",
      memoryOn: "memoria activada",
      change: "Cambiar",
      tryTitle: "Prueba uno para empezar",
      tryCode: "Abre un proyecto y explica cómo está organizado",
      tryChat: "Planifica un fin de semana en Lisboa con un presupuesto aproximado",
      tryDesign: "Una landing page para mi proyecto personal, en tres variantes",
      brought: "Importado",
      broughtText: "{{items}} de {{app}}",
      broughtLearning_one: "aún aprendiendo de {{count}} chat",
      broughtLearning_many: "aún aprendiendo de {{count}} chats",
      broughtLearning_other: "aún aprendiendo de {{count}} chats",
      open: "Abrir Mokun"
    }
  },
  fr: {
    progress: "Étape {{step}} sur {{total}}",
    starting: "Mokun démarre — cela prend un instant.",
    startFailed:
      "Mokun n’a pas pu démarrer. Vous pourrez le configurer plus tard dans les Paramètres.",
    retry: "Réessayer",
    skipSetup: "Ignorer la configuration",
    skipStep: "Ignorer pour l’instant",
    back: "Retour",
    continue: "Continuer",
    welcome: {
      title: "Bienvenue dans Mokun",
      subtitle:
        "Un compagnon pour le code, le chat et le design, qui fonctionne sur {{device}}. Deux minutes pour le régler à votre goût. Chaque étape peut attendre.",
      getStarted: "Commencer",
      privacy: "Vos chats, fichiers et souvenirs restent sur {{device}}."
    },
    model: {
      title: "Choisissez qui réfléchit",
      subtitle:
        "Un modèle sur {{device}} garde tout privé. Un modèle dans le cloud est plus rapide sur les tâches difficiles. Vous pouvez changer à tout moment depuis le champ de saisie.",
      local: "Sur {{device}}",
      cloud: "Dans le cloud",
      allProviders: "Tous les fournisseurs",
      showAll: "Afficher tous les fournisseurs",
      showFewer: "Afficher moins",
      loadFailed: "Les fournisseurs n’ont pas pu être chargés.",
      keyStore: "Les clés sont enregistrées dans {{store}}, jamais dans un fichier.",
      status: {
        checking: "Vérification…",
        running: "En cours d’exécution",
        context: "{{count}}k de contexte",
        loadModel: "En cours d’exécution, chargez un modèle dans {{name}}",
        notRunning: "Arrêté"
      },
      checkAgain: "Vérifier à nouveau",
      howToInstall: "Comment l’installer",
      use: "Utiliser",
      inUse: "Utilisé",
      custom: {
        name: "Serveur compatible OpenAI",
        detail:
          "Tout serveur doté d’une API compatible OpenAI — sur {{device}}, sur votre réseau ou hébergé",
        add: "Ajouter",
        title: "Ajouter un serveur compatible OpenAI",
        nameLabel: "Nom (facultatif)",
        urlInvalid: "Saisissez une adresse complète commençant par http:// ou https://."
      },
      useFailed: "Impossible de passer à ce serveur.",
      addKey: "Ajouter une clé",
      changeKey: "Changer la clé",
      keySaved: "Clé enregistrée",
      signIn: "Se connecter",
      modal: {
        title: "Connecter {{name}}",
        getKey: "Obtenir une clé",
        fetch: "Récupérer les modèles",
        fetching: "Récupération des modèles…",
        noModels: "Cette clé n’a renvoyé aucun modèle.",
        modelsTitle: "Modèles à utiliser",
        filter: "Filtrer les modèles",
        save: "Enregistrer",
        saving: "Enregistrement…",
        cancel: "Annuler"
      }
    },
    connectors: {
      title: "Connectez les apps dans lesquelles vous travaillez",
      subtitle:
        "Un clic ouvre la connexion de l’app dans votre navigateur. Mokun ne reçoit que ce que vous y autorisez, et demande avant de modifier quoi que ce soit.",
      search: "Rechercher des connecteurs",
      none: "Aucun connecteur ne correspond à votre recherche.",
      loading: "Chargement des connecteurs…",
      loadFailed: "Les connecteurs n’ont pas pu être chargés.",
      elseTitle: "Autre chose ?",
      elseText:
        "Ajoutez tout autre serveur MCP à partir de sa configuration, plus tard aussi, dans {{where}}."
    },
    tools: {
      title: "Désactivez les outils dont vous avez rarement besoin",
      subtitle:
        "À chaque message, Mokun explique au modèle comment fonctionne chacun de ses outils. Voici les plus volumineux. Désactiver un outil dont vous avez rarement besoin raccourcit chaque message, et les réponses commencent plus tôt, surtout avec un modèle sur {{device}}. Rien n’est perdu : la première fois qu’un chat en a besoin, Mokun va le chercher, ce qui prend un peu plus de temps cette fois-là.",
      footnote: "Activez ou désactivez des outils un par un à tout moment dans {{where}}.",
      summaries: {
        word: "Rédiger des documents Word",
        spreadsheets: "Créer des classeurs Excel",
        presentations: "Créer des présentations PowerPoint",
        officeEdits: "Modifier vos fichiers Word, Excel et PowerPoint existants",
        whiteboards: "Esquisser des diagrammes et des tableaux pour organiser des idées",
        browser: "Ouvrir des sites web dans le panneau du navigateur et les parcourir"
      }
    },
    style: {
      title: "Comment Mokun doit-il répondre ?",
      subtitle:
        "Choisissez une longueur et un ton. L’aperçu montre toujours la même réponse. Cela s’ajoute aux instructions propres à Mokun et ne les remplace jamais."
    },
    about: {
      title: "Parlez de vous à Mokun",
      subtitle:
        "Facultatif. Mokun le lit dans chaque chat, en plus de ses propres instructions. Vous pouvez le modifier à tout moment dans {{where}}."
    },
    ready: {
      title: "Tout est prêt",
      subtitle: "Voici ce que Mokun va utiliser. Tout peut être modifié plus tard.",
      model: "Modèle",
      connectors: "Connecteurs",
      tools: "Outils",
      toolsAllOn: "Tous activés",
      toolsOff_one: "{{count}} désactivé, chargé quand un chat en a besoin",
      toolsOff_other: "{{count}} désactivés, chargés quand un chat en a besoin",
      toolsOff_many: "{{count}} de désactivés, chargés quand un chat en a besoin",
      style: "Style de réponse",
      about: "À propos de vous",
      modelNone: "Pas encore de modèle : ajoutez-en un pour commencer",
      titleNoModel: "Presque prêt",
      subtitleNoModel:
        "Mokun a besoin d’un modèle pour répondre. Ajoutez-en un maintenant, ou ouvrez Mokun et faites-le plus tard.",
      addModel: "Ajouter un modèle",
      styleDefault: "Par défaut",
      connectorsNone: "Aucun pour l’instant",
      connectorsMore: "{{names}} +{{extra}}",
      aboutNone: "Rien d’ajouté",
      aboutSome: "Ajouté",
      memoryOn: "mémoire activée",
      change: "Modifier",
      tryTitle: "Essayez-en un pour commencer",
      tryCode: "Ouvrez un projet et expliquez comment il est construit",
      tryChat: "Planifie un week-end à Lisbonne avec un budget approximatif",
      tryDesign: "Une landing page pour mon projet perso, en trois variantes",
      brought: "Importé",
      broughtText: "{{items}} depuis {{app}}",
      broughtLearning_one: "apprend encore de {{count}} chat",
      broughtLearning_many: "apprend encore de {{count}} chats",
      broughtLearning_other: "apprend encore de {{count}} chats",
      open: "Ouvrir Mokun"
    }
  },
  "zh-Hans": {
    progress: "第 {{step}} 步，共 {{total}} 步",
    starting: "Mokun 正在启动，请稍候。",
    startFailed: "Mokun 无法启动。你可以稍后在“设置”中进行配置。",
    retry: "重试",
    skipSetup: "跳过设置",
    skipStep: "暂时跳过",
    back: "返回",
    continue: "继续",
    welcome: {
      title: "欢迎使用 Mokun",
      subtitle:
        "一个在{{device}}上运行的编程、聊天和设计助手。两分钟就能按你的习惯设置好，每一步都可以以后再做。",
      getStarted: "开始",
      privacy: "你的聊天、文件和记忆都保存在{{device}}上。"
    },
    model: {
      title: "选择由谁来思考",
      subtitle:
        "在{{device}}上运行的模型能让一切保持私密。云端模型处理难题更快。你随时可以在输入框中切换。",
      local: "在{{device}}上",
      cloud: "云端",
      allProviders: "所有提供商",
      showAll: "显示所有提供商",
      showFewer: "显示更少",
      loadFailed: "无法加载提供商。",
      keyStore: "密钥保存在{{store}}中，绝不会写入文件。",
      status: {
        checking: "正在检查…",
        running: "运行中",
        context: "{{count}}k 上下文",
        loadModel: "正在运行，请在 {{name}} 中加载模型",
        notRunning: "未运行"
      },
      checkAgain: "重新检查",
      howToInstall: "安装方法",
      use: "使用",
      inUse: "使用中",
      custom: {
        name: "兼容 OpenAI 的服务器",
        detail: "任何提供兼容 OpenAI 的 API 的服务器——在{{device}}上、你的网络中或托管均可",
        add: "添加",
        title: "添加兼容 OpenAI 的服务器",
        nameLabel: "名称（可选）",
        urlInvalid: "请输入以 http:// 或 https:// 开头的完整地址。"
      },
      useFailed: "无法切换到此服务器。",
      addKey: "添加密钥",
      changeKey: "更改密钥",
      keySaved: "密钥已保存",
      signIn: "登录",
      modal: {
        title: "连接 {{name}}",
        getKey: "获取密钥",
        fetch: "获取模型",
        fetching: "正在获取模型…",
        noModels: "此密钥没有返回任何模型。",
        modelsTitle: "要使用的模型",
        filter: "筛选模型",
        save: "保存",
        saving: "正在保存…",
        cancel: "取消"
      }
    },
    connectors: {
      title: "连接你常用的应用",
      subtitle:
        "点一下就会在浏览器中打开该应用自己的登录页面。Mokun 只会获得你在那里批准的权限，并且在做出任何更改前都会先询问。",
      search: "搜索连接器",
      none: "没有与你的搜索匹配的连接器。",
      loading: "正在加载连接器…",
      loadFailed: "无法加载连接器。",
      elseTitle: "还有别的需求？",
      elseText: "通过配置添加任意其他 MCP 服务器，以后也可以在 {{where}} 中进行。"
    },
    tools: {
      title: "关闭很少用到的工具",
      subtitle:
        "每条消息都会告诉模型 Mokun 的每个工具如何使用。这里列出的是最大的几个。关闭很少用到的工具后，每条消息都会变短，回答也会更早开始，在{{device}}上运行模型时尤其明显。关闭不会丢失任何功能：聊天第一次需要时，Mokun 会把它取回来，只有那一次会稍慢一些。",
      footnote: "随时可在{{where}}中单独开关工具。",
      summaries: {
        word: "撰写 Word 文档",
        spreadsheets: "创建 Excel 工作簿",
        presentations: "制作 PowerPoint 演示文稿",
        officeEdits: "修改已有的 Word、Excel 和 PowerPoint 文件",
        whiteboards: "绘制图表和白板来整理想法",
        browser: "在浏览器面板中打开网站并逐页操作"
      }
    },
    style: {
      title: "Mokun 应该怎样回答？",
      subtitle:
        "选择篇幅和语气，预览会展示同一个回答。这些设置是对 Mokun 自带指令的补充，不会取代它们。"
    },
    about: {
      title: "向 Mokun 介绍一下你自己",
      subtitle:
        "可选。Mokun 会在每个聊天中读取这些内容，作为自带指令之外的补充。你随时可以在 {{where}} 中修改。"
    },
    ready: {
      title: "一切就绪",
      subtitle: "这是 Mokun 将要使用的设置。之后都可以更改。",
      model: "模型",
      connectors: "连接器",
      tools: "工具",
      toolsAllOn: "全部开启",
      toolsOff_other: "{{count}} 个已关闭，聊天需要时取回",
      style: "回答风格",
      about: "关于你",
      modelNone: "还没有模型，添加一个即可开始",
      titleNoModel: "即将完成",
      subtitleNoModel: "Mokun 需要一个模型才能回答。现在添加一个，或先打开 Mokun，稍后再添加。",
      addModel: "添加模型",
      styleDefault: "默认",
      connectorsNone: "暂无",
      connectorsMore: "{{names}} 等 {{extra}} 个",
      aboutNone: "未添加",
      aboutSome: "已添加",
      memoryOn: "记忆已开启",
      change: "更改",
      tryTitle: "试试看，从这里开始",
      tryCode: "打开一个项目，并说明它是怎么搭建的",
      tryChat: "规划一次里斯本周末旅行，并给出大致预算",
      tryDesign: "为我的个人项目做一个落地页，给出三个版本",
      brought: "已带来",
      broughtText: "来自 {{app}} 的{{items}}",
      broughtLearning_other: "仍在从 {{count}} 个聊天中学习",
      open: "打开 Mokun"
    }
  },
  ja: {
    progress: "ステップ {{step}} / {{total}}",
    starting: "Mokun を起動しています。少しお待ちください。",
    startFailed: "Mokun を起動できませんでした。あとで「設定」から設定できます。",
    retry: "再試行",
    skipSetup: "設定をスキップ",
    skipStep: "今はスキップ",
    back: "戻る",
    continue: "続ける",
    welcome: {
      title: "Mokun へようこそ",
      subtitle:
        "{{device}}で動く、コーディング・チャット・デザインのパートナーです。2 分でお好みに合わせて設定できます。どのステップも後回しにできます。",
      getStarted: "はじめる",
      privacy: "チャット、ファイル、メモリは{{device}}に保存されます。"
    },
    model: {
      title: "考える役を選ぶ",
      subtitle:
        "{{device}}上のモデルなら、すべて非公開のままです。クラウドのモデルは難しいタスクで高速です。入力欄からいつでも切り替えられます。",
      local: "{{device}}上",
      cloud: "クラウド",
      allProviders: "すべてのプロバイダ",
      showAll: "すべてのプロバイダを表示",
      showFewer: "表示を減らす",
      loadFailed: "プロバイダを読み込めませんでした。",
      keyStore: "キーは{{store}}に保存され、ファイルには保存されません。",
      status: {
        checking: "確認中…",
        running: "実行中",
        context: "コンテキスト {{count}}k",
        loadModel: "実行中です。{{name}} でモデルを読み込んでください",
        notRunning: "停止中"
      },
      checkAgain: "もう一度確認",
      howToInstall: "インストール方法",
      use: "使う",
      inUse: "使用中",
      custom: {
        name: "OpenAI 互換サーバ",
        detail:
          "OpenAI 互換 API を備えたサーバならどれでも。{{device}}上、ネットワーク上、ホスト型のいずれも使えます",
        add: "追加",
        title: "OpenAI 互換サーバを追加",
        nameLabel: "名前（任意）",
        urlInvalid: "http:// または https:// で始まる完全なアドレスを入力してください。"
      },
      useFailed: "このサーバに切り替えられませんでした。",
      addKey: "キーを追加",
      changeKey: "キーを変更",
      keySaved: "キーを保存済み",
      signIn: "サインイン",
      modal: {
        title: "{{name}} を接続",
        getKey: "キーを取得",
        fetch: "モデルを取得",
        fetching: "モデルを取得中…",
        noModels: "このキーではモデルが返されませんでした。",
        modelsTitle: "使用するモデル",
        filter: "モデルを絞り込む",
        save: "保存",
        saving: "保存中…",
        cancel: "キャンセル"
      }
    },
    connectors: {
      title: "普段使うアプリを接続",
      subtitle:
        "ワンクリックで、アプリ自身のサインイン画面がブラウザで開きます。Mokun が受け取るのはそこで承認した内容だけで、何かを変更する前には確認します。",
      search: "コネクタを検索",
      none: "検索に一致するコネクタはありません。",
      loading: "コネクタを読み込み中…",
      loadFailed: "コネクタを読み込めませんでした。",
      elseTitle: "ほかにもありますか？",
      elseText: "ほかの MCP サーバも設定から追加できます。あとから {{where}} でもできます。"
    },
    tools: {
      title: "あまり使わないツールをオフにする",
      subtitle:
        "Mokun はメッセージのたびに、各ツールの使い方をモデルに伝えます。ここに並ぶのは特に大きなツールです。あまり使わないものをオフにするとメッセージが短くなり、回答が早く始まります。特に{{device}}上のモデルで効果があります。オフにしても失われるものはありません。チャットで初めて必要になったときに Mokun が取り込みます。その 1 回だけ少し時間がかかります。",
      footnote: "個々のツールは{{where}}でいつでもオン／オフできます。",
      summaries: {
        word: "Word 文書を作成",
        spreadsheets: "Excel ブックを作成",
        presentations: "PowerPoint のスライドを作成",
        officeEdits: "手持ちの Word、Excel、PowerPoint ファイルを変更",
        whiteboards: "図やボードを描いてアイデアを整理",
        browser: "ブラウザペインで Web サイトを開いて操作"
      }
    },
    style: {
      title: "Mokun の回答のしかたは？",
      subtitle:
        "長さとトーンを選ぶと、同じ回答がプレビューに表示されます。これは Mokun 自身の指示に加えるもので、置き換えることはありません。"
    },
    about: {
      title: "Mokun に自分のことを伝える",
      subtitle:
        "任意です。Mokun は自身の指示に加えて、これをすべてのチャットで読みます。{{where}}でいつでも変更できます。"
    },
    ready: {
      title: "準備完了",
      subtitle: "Mokun はこの内容を使います。すべて後から変更できます。",
      model: "モデル",
      connectors: "コネクタ",
      tools: "ツール",
      toolsAllOn: "すべてオン",
      toolsOff_other: "{{count}} 件オフ（チャットで必要になると取り込み）",
      style: "回答スタイル",
      about: "自分について",
      modelNone: "モデルがまだありません。追加して始めましょう",
      titleNoModel: "もうすぐ完了",
      subtitleNoModel:
        "Mokun が答えるにはモデルが必要です。今すぐ追加するか、Mokun を開いてあとで追加してください。",
      addModel: "モデルを追加",
      styleDefault: "デフォルト",
      connectorsNone: "まだありません",
      connectorsMore: "{{names}} ほか {{extra}} 件",
      aboutNone: "未入力",
      aboutSome: "入力済み",
      memoryOn: "メモリはオン",
      change: "変更",
      tryTitle: "まずは 1 つ試す",
      tryCode: "プロジェクトを開いて、どう構成されているか説明して",
      tryChat: "リスボンの週末旅行を、大まかな予算つきで計画して",
      tryDesign: "個人プロジェクトのランディングページを 3 パターンで",
      brought: "引き継ぎ済み",
      broughtText: "{{app}} から：{{items}}",
      broughtLearning_other: "チャット {{count}} 件から学習中",
      open: "Mokun を開く"
    }
  }
};
