import type { SectionCatalogs } from "../section.js";

/**
 * First-run onboarding (seven steps). The answer-style and "About you" controls
 * of the "You" step live in `personalization.ts`, shared with Settings.
 */
const en = {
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
      "A coding, chat and design companion that runs on {{device}}. Two minutes to set up — every step can wait.",
    getStarted: "Get started",
    privacy: "Your chats, files and memory stay on {{device}}.",
    cup: "The Mokun cup"
  },
  model: {
    title: "Choose who does the thinking",
    subtitle:
      "Private on {{device}}, or faster in the cloud. You can switch any time in the composer.",
    local: "On {{device}}",
    cloud: "In the cloud",
    showFewer: "Show fewer",
    loadFailed: "Providers could not be loaded.",
    keyStore: "Keys are stored in {{store}}, never in a file.",
    keyUntilQuit: "Keys are kept until Mokun quits, never in a file.",
    keyFile: "Keys are stored encrypted in a file on this computer.",
    status: {
      checking: "Looking for model servers…",
      running: "Running",
      context: "{{count}}k context",
      loadModel: "Running, load a model in {{name}}",
      notRunning: "Not running"
    },
    checkAgain: "Check again",
    howToInstall: "Install",
    inUse: "In use",
    custom: {
      name: "OpenAI-compatible server",
      detail: "Local, on your network or hosted",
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
    },
    found: "Found on {{device}}",
    useServer: "Use {{name}}",
    alsoLocal: "Also on {{device}}",
    allCount: "All {{count}} providers"
  },
  tools: {
    summaries: {
      word: "Write Word documents",
      spreadsheets: "Build Excel workbooks",
      presentations: "Make PowerPoint slide decks",
      officeEdits: "Change Word, Excel and PowerPoint files you already have",
      whiteboards: "Sketch diagrams and boards to arrange ideas on",
      browser: "Open websites in the browser pane and click through them"
    }
  },
  ready: {
    title: "You’re all set",
    subtitle: "Here is what Mokun will use.",
    model: "Model",
    toolsOff_one: "{{count}} large tool off",
    toolsOff_other: "{{count}} large tools off",
    modelNone: "No model yet — add one to start",
    titleNoModel: "Almost ready",
    subtitleNoModel: "Mokun needs a model to answer. Add one now, or open Mokun and add it later.",
    connectorsNone: "None yet",
    connectorsMore: "{{names}} +{{extra}}",
    change: "Change",
    tryTitle: "Try one to start",
    tryCode: "Open a project and explain how it is put together",
    tryChat: "Plan a weekend trip to Lisbon with a rough budget",
    tryDesign: "A landing page for my side project, in three variants",
    brought: "Brought along",
    broughtText: "{{items}} from {{app}}",
    broughtLearning_one: "still learning from {{count}} chat",
    broughtLearning_other: "still learning from {{count}} chats",
    open: "Open Mokun",
    apps: "Apps & tools",
    you: "You",
    aboutAdded: "About you added",
    default: "Default"
  },
  connect: {
    search: "Search connectors",
    none: "No connector matches your search.",
    loading: "Loading connectors…",
    loadFailed: "Connectors could not be loaded.",
    title: "Connect your apps and tools",
    subtitle:
      "Mokun only gets what you approve in each app’s own sign-in, and asks before it changes anything.",
    apps: "Apps",
    tools: "Large tools",
    toolsNote:
      "Off makes every answer start sooner. A chat still fetches one the first time it needs it.",
    addCustom: "Add a custom connector",
    hint: "Change both later in Settings."
  },
  steps: {
    label: "Setup steps",
    welcome: "Welcome",
    model: "Model",
    bring: "Bring along",
    connect: "Connect",
    you: "You",
    terminal: "Terminal",
    ready: "Ready"
  },
  terminal: {
    title: "Mokun in the terminal",
    subtitle:
      "Type “mokun” in a project folder and carry on there, with the same models, chats and settings.",
    command: "“mokun” command",
    installed: "Set up",
    everywhere: "Works in every terminal",
    missing: "Not available in this copy of Mokun",
    tryTitle: "Try it in a project folder",
    tryOpen: "opens Mokun in this folder",
    tryContinue: "continues the last chat",
    tryOnce: "answers once, without the interface"
  },
  bring: { hint: "Read on {{device}}. Nothing is kept until you have reviewed it." },
  you: {
    title: "Make Mokun yours",
    subtitle: "All optional. This adds to Mokun’s own instructions; it never replaces them.",
    hint: "Stored on {{device}}. A cloud model gets it with your messages."
  }
} as const;

export const onboarding: SectionCatalogs<typeof en> = {
  en,
  de: {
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
        "Ein Begleiter für Code, Chat und Design, der auf {{device}} läuft. Zwei Minuten Einrichtung – jeder Schritt kann warten.",
      getStarted: "Los geht’s",
      privacy: "Deine Chats, Dateien und Erinnerungen bleiben auf {{device}}.",
      cup: "Die Mokun-Tasse"
    },
    model: {
      title: "Wähle dein Modell",
      subtitle:
        "Privat auf {{device}} oder schneller in der Cloud. Du kannst jederzeit im Eingabefeld wechseln.",
      local: "Auf {{device}}",
      cloud: "In der Cloud",
      showFewer: "Weniger anzeigen",
      loadFailed: "Die Anbieter konnten nicht geladen werden.",
      keyStore: "Schlüssel liegen in {{store}}, nie in einer Datei.",
      keyUntilQuit: "Schlüssel bleiben bis zum Beenden von Mokun und stehen nie in einer Datei.",
      keyFile: "Schlüssel liegen verschlüsselt in einer Datei auf diesem Computer.",
      status: {
        checking: "Suche nach Modellservern…",
        running: "Läuft",
        context: "{{count}}k Kontext",
        loadModel: "Läuft, lade ein Modell in {{name}}",
        notRunning: "Läuft nicht"
      },
      checkAgain: "Erneut prüfen",
      howToInstall: "Installieren",
      inUse: "Aktiv",
      custom: {
        name: "OpenAI-kompatibler Server",
        detail: "Lokal, im Netzwerk oder gehostet",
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
        noModels: "Für diesen Schlüssel wurden keine Modelle gefunden.",
        modelsTitle: "Verfügbare Modelle",
        filter: "Modelle filtern",
        save: "Speichern",
        saving: "Wird gespeichert…",
        cancel: "Abbrechen"
      },
      found: "Auf {{device}} gefunden",
      useServer: "{{name}} verwenden",
      alsoLocal: "Auch auf {{device}}",
      allCount: "Alle {{count}} Anbieter"
    },
    tools: {
      summaries: {
        word: "Word-Dokumente schreiben",
        spreadsheets: "Excel-Arbeitsmappen erstellen",
        presentations: "PowerPoint-Präsentationen erstellen",
        officeEdits: "Vorhandene Word-, Excel- und PowerPoint-Dateien ändern",
        whiteboards: "Diagramme und Boards skizzieren, um Ideen zu ordnen",
        browser: "Websites im Browser-Bereich öffnen und durchklicken"
      }
    },
    ready: {
      title: "Alles bereit",
      subtitle: "Mit diesen Einstellungen startest du.",
      model: "Modell",
      toolsOff_one: "{{count}} großes Tool aus",
      toolsOff_other: "{{count}} große Tools aus",
      modelNone: "Noch kein Modell – füge eins hinzu, um zu starten",
      titleNoModel: "Fast fertig",
      subtitleNoModel:
        "Mokun braucht ein Modell, um zu antworten. Füge jetzt eins hinzu oder öffne Mokun und füge es später hinzu.",
      connectorsNone: "Noch keine",
      connectorsMore: "{{names}} +{{extra}}",
      change: "Ändern",
      tryTitle: "Probiere direkt etwas aus",
      tryCode: "Öffne ein Projekt und erkläre, wie es aufgebaut ist",
      tryChat: "Plane einen Wochenendtrip nach Lissabon mit grobem Budget",
      tryDesign: "Eine Landingpage für mein Nebenprojekt, in drei Varianten",
      brought: "Übernommen",
      broughtText: "{{items}} aus {{app}}",
      broughtLearning_one: "lernt noch aus {{count}} Chat",
      broughtLearning_other: "lernt noch aus {{count}} Chats",
      open: "Mokun öffnen",
      apps: "Apps & Tools",
      you: "Du",
      aboutAdded: "Angaben zu dir ergänzt",
      default: "Standard"
    },
    connect: {
      search: "Connectors durchsuchen",
      none: "Kein Connector passt zu deiner Suche.",
      loading: "Connectors werden geladen…",
      loadFailed: "Die Connectors konnten nicht geladen werden.",
      title: "Verbinde deine Apps und Tools",
      subtitle:
        "Mokun bekommt nur, was du in der Anmeldung der jeweiligen App freigibst, und fragt nach, bevor es etwas ändert.",
      apps: "Apps",
      tools: "Große Tools",
      toolsNote:
        "Sind sie aus, starten Antworten schneller. Braucht ein Chat eins davon, lädt er es bei Bedarf nach.",
      addCustom: "Eigenen Connector hinzufügen",
      hint: "Beides änderst du später in den Einstellungen."
    },
    steps: {
      label: "Einrichtungsschritte",
      welcome: "Willkommen",
      model: "Modell",
      bring: "Übernehmen",
      connect: "Verbinden",
      you: "Du",
      terminal: "Terminal",
      ready: "Fertig"
    },
    terminal: {
      title: "Mokun im Terminal",
      subtitle:
        "Tippe in einem Projektordner „mokun“ und arbeite dort weiter, mit denselben Modellen, Chats und Einstellungen.",
      command: "Befehl „mokun“",
      installed: "Eingerichtet",
      everywhere: "Ab jetzt in jedem Terminal",
      missing: "In dieser Mokun-Installation nicht verfügbar",
      tryTitle: "Probiere es in einem Projektordner aus",
      tryOpen: "öffnet Mokun in diesem Ordner",
      tryContinue: "macht beim letzten Chat weiter",
      tryOnce: "antwortet einmal, ohne Oberfläche"
    },
    bring: {
      hint: "Wird auf {{device}} eingelesen. Nichts wird gespeichert, bevor du es geprüft hast."
    },
    you: {
      title: "Passe Mokun an dich an",
      subtitle: "Alles optional. Das ergänzt Mokuns eigene Anweisungen und ersetzt sie nie.",
      hint: "Wird auf {{device}} gespeichert. Ein Cloud-Modell erhält es mit deinen Nachrichten."
    }
  },
  es: {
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
        "Un compañero de código, chat y diseño que funciona en {{device}}. Dos minutos para configurarlo; cada paso puede esperar.",
      getStarted: "Empezar",
      privacy: "Tus chats, archivos y recuerdos se quedan en {{device}}.",
      cup: "La taza de Mokun"
    },
    model: {
      title: "Elige tu modelo",
      subtitle:
        "Privado en {{device}} o más rápido en la nube. Puedes cambiar cuando quieras desde el campo de mensaje.",
      local: "En {{device}}",
      cloud: "En la nube",
      showFewer: "Mostrar menos",
      loadFailed: "No se pudieron cargar los proveedores.",
      keyStore: "Las claves se guardan en {{store}}, nunca en un archivo.",
      keyUntilQuit: "Las claves se conservan hasta cerrar Mokun, nunca en un archivo.",
      keyFile: "Las claves se guardan cifradas en un archivo de este equipo.",
      status: {
        checking: "Buscando servidores de modelos…",
        running: "En ejecución",
        context: "{{count}}k de contexto",
        loadModel: "En ejecución, carga un modelo en {{name}}",
        notRunning: "No está en ejecución"
      },
      checkAgain: "Comprobar de nuevo",
      howToInstall: "Instalar",
      inUse: "En uso",
      custom: {
        name: "Servidor compatible con OpenAI",
        detail: "Local, en tu red o alojado",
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
      },
      found: "Encontrado en {{device}}",
      useServer: "Usar {{name}}",
      alsoLocal: "También en {{device}}",
      allCount: "Los {{count}} proveedores"
    },
    tools: {
      summaries: {
        word: "Escribir documentos de Word",
        spreadsheets: "Crear libros de Excel",
        presentations: "Crear presentaciones de PowerPoint",
        officeEdits: "Cambiar archivos de Word, Excel y PowerPoint que ya tienes",
        whiteboards: "Esbozar diagramas y tableros para ordenar ideas",
        browser: "Abrir sitios web en el panel del navegador y recorrerlos"
      }
    },
    ready: {
      title: "Todo listo",
      subtitle: "Así queda configurado Mokun.",
      model: "Modelo",
      toolsOff_one: "{{count}} herramienta grande desactivada",
      toolsOff_other: "{{count}} herramientas grandes desactivadas",
      toolsOff_many: "{{count}} de herramientas grandes desactivadas",
      modelNone: "Aún no hay modelo: añade uno para empezar",
      titleNoModel: "Casi listo",
      subtitleNoModel:
        "Mokun necesita un modelo para responder. Añade uno ahora o abre Mokun y hazlo más tarde.",
      connectorsNone: "Ninguno todavía",
      connectorsMore: "{{names}} +{{extra}}",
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
      open: "Abrir Mokun",
      apps: "Apps y herramientas",
      you: "Tú",
      aboutAdded: "Datos sobre ti añadidos",
      default: "Predeterminado"
    },
    connect: {
      search: "Buscar conectores",
      none: "Ningún conector coincide con tu búsqueda.",
      loading: "Cargando conectores…",
      loadFailed: "No se pudieron cargar los conectores.",
      title: "Conecta tus apps y herramientas",
      subtitle:
        "Mokun solo recibe lo que apruebes en el inicio de sesión de cada app y pregunta antes de cambiar nada.",
      apps: "Apps",
      tools: "Herramientas grandes",
      toolsNote:
        "Desactivadas, las respuestas empiezan más rápido. Si un chat necesita una, la carga en ese momento.",
      addCustom: "Añadir un conector personalizado",
      hint: "Puedes cambiar ambas cosas más tarde en Ajustes."
    },
    steps: {
      label: "Pasos de configuración",
      welcome: "Bienvenida",
      model: "Modelo",
      bring: "Importar",
      connect: "Conectar",
      you: "Tú",
      terminal: "Terminal",
      ready: "Listo"
    },
    terminal: {
      title: "Mokun en el terminal",
      subtitle:
        "Escribe «mokun» en la carpeta de un proyecto y sigue allí, con los mismos modelos, chats y ajustes.",
      command: "Comando «mokun»",
      installed: "Configurado",
      everywhere: "Disponible en cualquier terminal",
      missing: "No disponible en esta instalación de Mokun",
      tryTitle: "Pruébalo en la carpeta de un proyecto",
      tryOpen: "abre Mokun en esta carpeta",
      tryContinue: "continúa el último chat",
      tryOnce: "responde una vez, sin interfaz"
    },
    bring: { hint: "Se lee en {{device}}. No se guarda nada hasta que lo revises." },
    you: {
      title: "Adapta Mokun a ti",
      subtitle:
        "Todo es opcional. Esto se suma a las instrucciones propias de Mokun y nunca las sustituye.",
      hint: "Se guarda en {{device}}. Un modelo en la nube lo recibe junto con tus mensajes."
    }
  },
  fr: {
    starting: "Mokun démarre, cela prend un instant.",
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
        "Un compagnon pour le code, le chat et le design, qui fonctionne sur {{device}}. Deux minutes de configuration : chaque étape peut attendre.",
      getStarted: "Commencer",
      privacy: "Vos chats, fichiers et souvenirs restent sur {{device}}.",
      cup: "La tasse de Mokun"
    },
    model: {
      title: "Choisissez votre modèle",
      subtitle:
        "Privé sur {{device}} ou plus rapide dans le cloud. Vous pouvez changer à tout moment depuis le champ de saisie.",
      local: "Sur {{device}}",
      cloud: "Dans le cloud",
      showFewer: "Afficher moins",
      loadFailed: "Les fournisseurs n’ont pas pu être chargés.",
      keyStore: "Les clés sont enregistrées dans {{store}}, jamais dans un fichier.",
      keyUntilQuit:
        "Les clés sont conservées jusqu’à la fermeture de Mokun, jamais dans un fichier.",
      keyFile: "Les clés sont enregistrées chiffrées dans un fichier sur cet ordinateur.",
      status: {
        checking: "Recherche de serveurs de modèles…",
        running: "En cours d’exécution",
        context: "{{count}}k de contexte",
        loadModel: "En cours d’exécution, chargez un modèle dans {{name}}",
        notRunning: "Arrêté"
      },
      checkAgain: "Vérifier à nouveau",
      howToInstall: "Installer",
      inUse: "Utilisé",
      custom: {
        name: "Serveur compatible OpenAI",
        detail: "Local, sur votre réseau ou hébergé",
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
      },
      found: "Trouvé sur {{device}}",
      useServer: "Utiliser {{name}}",
      alsoLocal: "Aussi sur {{device}}",
      allCount: "Les {{count}} fournisseurs"
    },
    tools: {
      summaries: {
        word: "Rédiger des documents Word",
        spreadsheets: "Créer des classeurs Excel",
        presentations: "Créer des présentations PowerPoint",
        officeEdits: "Modifier vos fichiers Word, Excel et PowerPoint existants",
        whiteboards: "Esquisser des diagrammes et des tableaux pour organiser des idées",
        browser: "Ouvrir des sites web dans le panneau du navigateur et les parcourir"
      }
    },
    ready: {
      title: "Tout est prêt",
      subtitle: "Voici votre configuration.",
      model: "Modèle",
      toolsOff_one: "{{count}} outil volumineux désactivé",
      toolsOff_other: "{{count}} outils volumineux désactivés",
      toolsOff_many: "{{count}} d’outils volumineux désactivés",
      modelNone: "Pas encore de modèle : ajoutez-en un pour commencer",
      titleNoModel: "Presque prêt",
      subtitleNoModel:
        "Mokun a besoin d’un modèle pour répondre. Ajoutez-en un maintenant, ou ouvrez Mokun et faites-le plus tard.",
      connectorsNone: "Aucun pour l’instant",
      connectorsMore: "{{names}} +{{extra}}",
      change: "Modifier",
      tryTitle: "Essayez-en un pour commencer",
      tryCode: "Ouvrez un projet et expliquez comment il est construit",
      tryChat: "Planifiez un week-end à Lisbonne avec un budget approximatif",
      tryDesign: "Une landing page pour mon projet perso, en trois variantes",
      brought: "Importé",
      broughtText: "{{items}} depuis {{app}}",
      broughtLearning_one: "apprend encore de {{count}} chat",
      broughtLearning_many: "apprend encore de {{count}} chats",
      broughtLearning_other: "apprend encore de {{count}} chats",
      open: "Ouvrir Mokun",
      apps: "Apps et outils",
      you: "Vous",
      aboutAdded: "Infos sur vous ajoutées",
      default: "Par défaut"
    },
    connect: {
      search: "Rechercher des connecteurs",
      none: "Aucun connecteur ne correspond à votre recherche.",
      loading: "Chargement des connecteurs…",
      loadFailed: "Les connecteurs n’ont pas pu être chargés.",
      title: "Connectez vos apps et vos outils",
      subtitle:
        "Mokun ne reçoit que ce que vous autorisez dans la connexion de chaque app, et demande avant de modifier quoi que ce soit.",
      apps: "Apps",
      tools: "Outils volumineux",
      toolsNote:
        "Désactivés, les réponses démarrent plus vite. Si un chat a besoin d’un outil, il le charge au moment voulu.",
      addCustom: "Ajouter un connecteur personnalisé",
      hint: "Modifiez les deux plus tard dans les Paramètres."
    },
    steps: {
      label: "Étapes de configuration",
      welcome: "Bienvenue",
      model: "Modèle",
      bring: "Importer",
      connect: "Connecter",
      you: "Vous",
      terminal: "Terminal",
      ready: "Prêt"
    },
    terminal: {
      title: "Mokun dans le terminal",
      subtitle:
        "Tapez « mokun » dans un dossier de projet pour y continuer votre travail, avec les mêmes modèles, chats et paramètres.",
      command: "Commande « mokun »",
      installed: "Configurée",
      everywhere: "Disponible dans tous les terminaux",
      missing: "Non disponible dans cette installation de Mokun",
      tryTitle: "Essayez-la dans un dossier de projet",
      tryOpen: "ouvre Mokun dans ce dossier",
      tryContinue: "reprend le dernier chat",
      tryOnce: "répond une fois, sans interface"
    },
    bring: { hint: "Lu sur {{device}}. Rien n’est conservé tant que vous ne l’avez pas relu." },
    you: {
      title: "Personnalisez Mokun",
      subtitle:
        "Tout est facultatif. Cela s’ajoute aux instructions propres à Mokun et ne les remplace jamais.",
      hint: "Enregistré sur {{device}}. Un modèle dans le cloud le reçoit avec vos messages."
    }
  },
  ja: {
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
        "{{device}}で動く、コーディング・チャット・デザインのパートナーです。設定は 2 分ほどで、どのステップも後回しにできます。",
      getStarted: "はじめる",
      privacy: "チャット、ファイル、メモリは{{device}}に保存されます。",
      cup: "Mokun のカップ"
    },
    model: {
      title: "使うモデルを選ぶ",
      subtitle:
        "{{device}}上で非公開に使うことも、クラウドで高速に使うこともできます。入力欄からいつでも切り替えられます。",
      local: "{{device}}上",
      cloud: "クラウド",
      showFewer: "表示を減らす",
      loadFailed: "プロバイダを読み込めませんでした。",
      keyStore: "キーは{{store}}に保存され、ファイルには保存されません。",
      keyUntilQuit: "キーは Mokun を終了するまで保持され、ファイルには保存されません。",
      keyFile: "キーはこのコンピュータのファイルに暗号化して保存されます。",
      status: {
        checking: "モデルサーバを探しています…",
        running: "実行中",
        context: "コンテキスト {{count}}k",
        loadModel: "実行中です。{{name}} でモデルを読み込んでください",
        notRunning: "停止中"
      },
      checkAgain: "もう一度確認",
      howToInstall: "インストール",
      inUse: "使用中",
      custom: {
        name: "OpenAI 互換サーバ",
        detail: "ローカル、ネットワーク上、またはホスト型",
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
      },
      found: "{{device}}上で見つかりました",
      useServer: "{{name}} を使う",
      alsoLocal: "{{device}}上のその他のサーバ",
      allCount: "{{count}} 件のプロバイダすべて"
    },
    tools: {
      summaries: {
        word: "Word 文書を作成",
        spreadsheets: "Excel ブックを作成",
        presentations: "PowerPoint のスライドを作成",
        officeEdits: "手持ちの Word、Excel、PowerPoint ファイルを変更",
        whiteboards: "図やボードを描いてアイデアを整理",
        browser: "ブラウザペインで Web サイトを開いて操作"
      }
    },
    ready: {
      title: "準備完了",
      subtitle: "この設定で Mokun を開始します。",
      model: "モデル",
      toolsOff_other: "大きなツールを {{count}} 件オフ",
      modelNone: "モデルがまだありません。追加して始めましょう",
      titleNoModel: "もうすぐ完了",
      subtitleNoModel:
        "Mokun が答えるにはモデルが必要です。今すぐ追加するか、Mokun を開いてあとで追加してください。",
      connectorsNone: "まだありません",
      connectorsMore: "{{names}} ほか {{extra}} 件",
      change: "変更",
      tryTitle: "まずは 1 つ試す",
      tryCode: "プロジェクトを開いて、どう構成されているか説明して",
      tryChat: "リスボンの週末旅行を、大まかな予算つきで計画して",
      tryDesign: "個人プロジェクトのランディングページを 3 パターンで",
      brought: "引き継ぎ済み",
      broughtText: "{{app}} から：{{items}}",
      broughtLearning_other: "チャット {{count}} 件から学習中",
      open: "Mokun を開く",
      apps: "アプリとツール",
      you: "自分",
      aboutAdded: "自己紹介を追加済み",
      default: "デフォルト"
    },
    connect: {
      search: "コネクタを検索",
      none: "検索に一致するコネクタはありません。",
      loading: "コネクタを読み込み中…",
      loadFailed: "コネクタを読み込めませんでした。",
      title: "アプリとツールを接続",
      subtitle:
        "Mokun が受け取るのは、各アプリのサインイン画面で承認した内容だけです。何かを変更する前には確認します。",
      apps: "アプリ",
      tools: "大きなツール",
      toolsNote:
        "オフにしておくと応答の立ち上がりが速くなります。必要になったツールは、その場で自動的に読み込まれます。",
      addCustom: "カスタムコネクタを追加",
      hint: "どちらも後から設定で変更できます。"
    },
    steps: {
      label: "セットアップの手順",
      welcome: "ようこそ",
      model: "モデル",
      bring: "引き継ぎ",
      connect: "接続",
      you: "自分",
      terminal: "ターミナル",
      ready: "完了"
    },
    terminal: {
      title: "ターミナルで使う Mokun",
      subtitle:
        "プロジェクトのフォルダで「mokun」と入力すると、同じモデル、チャット、設定のまま作業を続けられます。",
      command: "「mokun」コマンド",
      installed: "設定済み",
      everywhere: "どのターミナルでも使えます",
      missing: "この Mokun では利用できません",
      tryTitle: "プロジェクトのフォルダで試す",
      tryOpen: "このフォルダで Mokun を開く",
      tryContinue: "最後のチャットを続ける",
      tryOnce: "画面を開かずに 1 回だけ回答する"
    },
    bring: { hint: "{{device}}上で読み込みます。確認するまで何も保存されません。" },
    you: {
      title: "Mokun を自分好みに",
      subtitle: "すべて任意です。Mokun 自身の指示に追加されるもので、置き換えることはありません。",
      hint: "{{device}}に保存されます。クラウドのモデルには、メッセージと一緒に送られます。"
    }
  },
  "zh-Hans": {
    starting: "Mokun 正在启动，请稍候。",
    startFailed: "Mokun 无法启动。你可以稍后在“设置”中配置。",
    retry: "重试",
    skipSetup: "跳过设置",
    skipStep: "暂时跳过",
    back: "返回",
    continue: "继续",
    welcome: {
      title: "欢迎使用 Mokun",
      subtitle:
        "运行在{{device}}上的编程、聊天与设计伙伴。两分钟即可完成设置，每一步也都能稍后再配。",
      getStarted: "开始",
      privacy: "你的聊天、文件和记忆都保存在{{device}}上。",
      cup: "Mokun 的杯子"
    },
    model: {
      title: "选择你的模型",
      subtitle: "在{{device}}上私密运行，或在云端获得更快的速度。随时可以在输入框里切换。",
      local: "在{{device}}上",
      cloud: "云端",
      showFewer: "显示更少",
      loadFailed: "无法加载提供商。",
      keyStore: "密钥保存在{{store}}中，绝不会写入文件。",
      keyUntilQuit: "密钥仅保留到退出 Mokun 为止，绝不会写入文件。",
      keyFile: "密钥会加密保存在这台电脑上的文件中。",
      status: {
        checking: "正在查找模型服务器…",
        running: "运行中",
        context: "{{count}}k 上下文",
        loadModel: "正在运行，请在 {{name}} 中加载模型",
        notRunning: "未运行"
      },
      checkAgain: "重新检查",
      howToInstall: "安装",
      inUse: "使用中",
      custom: {
        name: "兼容 OpenAI 的服务器",
        detail: "本地、网络中或托管",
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
        noModels: "这个密钥没有返回可用模型。",
        modelsTitle: "要使用的模型",
        filter: "筛选模型",
        save: "保存",
        saving: "正在保存…",
        cancel: "取消"
      },
      found: "在{{device}}上找到",
      useServer: "使用 {{name}}",
      alsoLocal: "{{device}}上的其他服务",
      allCount: "全部 {{count}} 个提供商"
    },
    tools: {
      summaries: {
        word: "撰写 Word 文档",
        spreadsheets: "创建 Excel 工作簿",
        presentations: "制作 PowerPoint 演示文稿",
        officeEdits: "修改已有的 Word、Excel 和 PowerPoint 文件",
        whiteboards: "绘制图表和白板来整理想法",
        browser: "在浏览器面板中打开网站并逐页操作"
      }
    },
    ready: {
      title: "一切就绪",
      subtitle: "以下是 Mokun 的当前配置。",
      model: "模型",
      toolsOff_other: "{{count}} 个大型工具已关闭",
      modelNone: "还没有模型，添加一个即可开始",
      titleNoModel: "即将完成",
      subtitleNoModel: "Mokun 需要一个模型才能回答。现在添加一个，或先打开 Mokun，稍后再添加。",
      connectorsNone: "暂无",
      connectorsMore: "{{names}} 等 {{extra}} 个",
      change: "更改",
      tryTitle: "试试看，从这里开始",
      tryCode: "打开一个项目，并说明它是怎么搭建的",
      tryChat: "规划一次里斯本周末旅行，并给出大致预算",
      tryDesign: "为我的个人项目做一个落地页，给出三个版本",
      brought: "已导入",
      broughtText: "来自 {{app}} 的{{items}}",
      broughtLearning_other: "仍在从 {{count}} 个聊天中学习",
      open: "打开 Mokun",
      apps: "应用和工具",
      you: "你",
      aboutAdded: "已添加关于你的信息",
      default: "默认"
    },
    connect: {
      search: "搜索连接器",
      none: "没有找到匹配的连接器。",
      loading: "正在加载连接器…",
      loadFailed: "无法加载连接器。",
      title: "连接你的应用和工具",
      subtitle:
        "Mokun 只会获得你在各个应用自己的登录页面中批准的权限，并且在做出任何更改前都会先询问。",
      apps: "应用",
      tools: "大型工具",
      toolsNote: "关闭后，回复响应会更快。聊天首次需要某个工具时，会自动按需加载。",
      addCustom: "添加自定义连接器",
      hint: "两者之后都可以在设置中更改。"
    },
    steps: {
      label: "设置步骤",
      welcome: "欢迎",
      model: "模型",
      bring: "导入",
      connect: "连接",
      you: "你",
      terminal: "终端",
      ready: "完成"
    },
    terminal: {
      title: "在终端中使用 Mokun",
      subtitle: "在项目文件夹中输入“mokun”，即可用相同的模型、聊天和设置继续工作。",
      command: "“mokun”命令",
      installed: "已设置",
      everywhere: "可在任何终端中使用",
      missing: "此 Mokun 安装中不可用",
      tryTitle: "在项目文件夹中试一试",
      tryOpen: "在此文件夹中打开 Mokun",
      tryContinue: "继续上一个聊天",
      tryOnce: "只回答一次，不打开界面"
    },
    bring: { hint: "在{{device}}上读取。在你确认之前不会保存任何内容。" },
    you: {
      title: "让 Mokun 更懂你",
      subtitle: "全部可选。这些内容会补充 Mokun 自带的指令，绝不会取代它们。",
      hint: "保存在{{device}}上。使用云端模型时会随你的消息一起发送。"
    }
  }
};
