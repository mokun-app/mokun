import type { SectionCatalogs } from "../section.js";

const en = {
  page: {
    title: "Connectors",
    description:
      "Apps and services Mokun can use, like your calendar, a database or your issue tracker. Available in every chat; a project can add its own or turn them off."
  },
  validation: {
    invalidJson: "Not valid JSON",
    expectedMap: 'Expected an object with an "mcpServers" map',
    noServers: "No servers in mcpServers"
  },
  probe: {
    failed: "Could not test the connector"
  },
  trust: {
    title: "Project connectors need trust",
    pending_one: "{{count}} connector is waiting for your approval before Mokun can start it.",
    pending_other:
      "{{count}} connectors are waiting for your approval before Mokun can start them.",
    reviewLabel: "Review pending connectors",
    review: "Review"
  },
  add: {
    title: "Add custom connector",
    hint: "Paste a server URL, an install command or link, or MCP JSON.",
    jsonLabel: "Add connector JSON",
    addLabel: "Add connector",
    adding: "Adding…",
    add: "Add",
    testLabel: "Test connection",
    testTitle: "Check reachability, sign-in and OAuth support without saving anything",
    testing: "Testing…",
    test: "Test connection",
    globalToggle: "Save for all chats",
    allWorkspaces: "All chats",
    thisWorkspace: "This project",
    resultLabel: "Connection test result",
    close: "Close"
  },
  connectors: {
    label: "Ready-made",
    title: "Ready-made",
    subtitle:
      "Connect opens the service’s own sign-in in your browser. Mokun then uses it when a task needs it.",
    connectedLabel: "{{name}} connected",
    connected: "Connected",
    addLabel: "Add connector {{name}}",
    addTitle: "Add this connector for all chats, then sign in when Mokun connects",
    connecting: "Connecting…",
    connect: "Connect"
  },
  rows: {
    badgeCode: "CODE",
    badgeBundled: "BUNDLED",
    badgeGlobal: "ALL CHATS",
    badgeProject: "THIS PROJECT",
    badgeShared: "GENERAL CHATS",
    bundledServer: "Bundled connector",
    configuredServer: "Custom connector",
    enable: "Enable connector {{name}}",
    tools: "Tools of connector {{name}}",
    edit: "Edit connector {{name}}",
    toolsTitle: "Tools",
    editTitle: "Edit connector",
    remove: "Remove connector {{name}}",
    removeTitle: "Delete connector",
    deleteTitle: "Delete {{name}}?",
    deleteButton: "Delete connector",
    headerLabel: "{{title}}, {{detail}}",
    globalTitle: "All chats",
    globalDetail: "Every project and general chat",
    projectTitle: "This project",
    projectDetail: "Only chats in this project",
    sharedTitle: "General chats",
    sharedDetail: "Only chats outside projects",
    awaitsIdleChat: "Starts when the running chat finishes",
    needsSignIn: "Needs sign-in",
    signInUnavailable: "Saved sign-in unavailable",
    signInAgain: "Sign in again",
    listLabel: "Connectors",
    deleteMessageGlobal:
      "This removes the connector from all chats, revokes any saved sign-in, and reloads its tools.",
    deleteMessageProject:
      "This removes the connector from this project, revokes any saved sign-in, and reloads its tools.",
    menuEdit: "Edit…",
    menuTools: "Tools…",
    menuDelete: "Delete…"
  },
  project: {
    title: "In this project",
    offInApp: "Off in the app",
    add: "Add for this project"
  },
  view: {
    loadFailed: "Could not load connectors",
    enableFailed: "Could not enable {{name}}",
    disableFailed: "Could not disable {{name}}",
    updateFailed: "Could not update {{name}}",
    reconnectFailed: "Could not reconnect {{name}}",
    pasteFirst: "Paste a valid connector JSON first.",
    rejected: "Runtime rejected the connector definition",
    updateServerFailed: "Could not update the connector",
    toolsFailed: "Could not update tools for {{name}}",
    addFailed: "Could not add the connector",
    removeFailed: "Could not remove {{name}}",
    enabled_one: "{{count}} enabled",
    enabled_other: "{{count}} enabled",
    total_one: "{{count}} total",
    total_other: "{{count}} total",
    addServer: "Add custom connector",
    emptyTitle: "No custom connectors yet",
    emptyText: "Add a connector and Mokun can use it whenever a task needs it."
  },
  editor: {
    toolsTitle: "{{name}} tools",
    editTitle: "Edit {{name}}",
    bundledSubtitle: "Turn off tools this bundled connector should not expose to the model.",
    editSubtitle:
      "Adjust the connector’s MCP server JSON. Disable tools you do not want the model to see.",
    notConnected:
      "Mokun could not connect to this connector, so its tools cannot be listed yet. Check the command or URL, then reconnect or toggle the connector off and on.",
    enableToList:
      "Enable and connect this connector to list its tools, then turn off the ones you do not need.",
    close: "Close editor",
    storedEnv: "Environment variables",
    storedHeaders: "Headers",
    storedKept: "Stored with this connector and kept when you save.",
    storedRemoved: "The address or program changed, so these values are removed when you save.",
    jsonLabel: "Edit connector JSON",
    tools: "Tools",
    reconnectLabel: "Reconnect connector {{name}}",
    reconnectTitle: "Reconnect connector",
    reconnect: "Reconnect",
    startInProject: "Start in project folder",
    startInProjectHint:
      "Only for connectors that need the project as their working folder. Files in the project can then influence how the connector starts.",
    toolToggle: "Enable tool {{tool}} of {{server}}",
    saveLabel: "Save connector",
    saving: "Saving…",
    save: "Save"
  }
} as const;

export const mcp: SectionCatalogs<typeof en> = {
  en,
  de: {
    page: {
      title: "Connectors",
      description:
        "Apps und Dienste, die Mokun nutzen kann, etwa dein Kalender, eine Datenbank oder dein Issue-Tracker. In jedem Chat verfügbar; ein Projekt kann eigene ergänzen oder sie abschalten."
    },
    validation: {
      invalidJson: "Kein gültiges JSON",
      expectedMap: "Erwartet wird ein Objekt mit einer „mcpServers“-Map",
      noServers: "Keine Server in mcpServers"
    },
    probe: {
      failed: "Der Connector konnte nicht getestet werden"
    },
    trust: {
      title: "Projekt-Connectors brauchen dein Vertrauen",
      pending_one: "{{count}} Connector wartet auf deine Freigabe, bevor Mokun ihn starten kann.",
      pending_other:
        "{{count}} Connectors warten auf deine Freigabe, bevor Mokun sie starten kann.",
      reviewLabel: "Ausstehende Connectors prüfen",
      review: "Prüfen"
    },
    add: {
      title: "Eigenen Connector hinzufügen",
      hint: "Füge eine Server-URL, einen Installationsbefehl oder -link oder MCP-JSON ein.",
      jsonLabel: "Connector-JSON hinzufügen",
      addLabel: "Connector hinzufügen",
      adding: "Wird hinzugefügt…",
      add: "Hinzufügen",
      testLabel: "Verbindung testen",
      testTitle:
        "Erreichbarkeit, Anmeldung und OAuth-Unterstützung prüfen, ohne etwas zu speichern",
      testing: "Wird getestet…",
      test: "Verbindung testen",
      globalToggle: "Für alle Chats speichern",
      allWorkspaces: "Alle Chats",
      thisWorkspace: "Dieses Projekt",
      resultLabel: "Ergebnis des Verbindungstests",
      close: "Schließen"
    },
    connectors: {
      label: "Fertig eingerichtet",
      title: "Fertig eingerichtet",
      subtitle:
        "„Verbinden“ öffnet die Anmeldung des Dienstes in deinem Browser. Mokun nutzt ihn danach, wenn eine Aufgabe ihn braucht.",
      connectedLabel: "{{name}} verbunden",
      connected: "Verbunden",
      addLabel: "Connector {{name}} hinzufügen",
      addTitle:
        "Diesen Connector für alle Chats hinzufügen und dich anmelden, sobald Mokun verbindet",
      connecting: "Verbindung wird hergestellt…",
      connect: "Verbinden"
    },
    rows: {
      badgeCode: "CODE",
      badgeBundled: "INTEGRIERT",
      badgeGlobal: "ALLE CHATS",
      badgeProject: "DIESES PROJEKT",
      badgeShared: "ALLGEMEINE CHATS",
      bundledServer: "Integrierter Connector",
      configuredServer: "Eigener Connector",
      enable: "Connector {{name}} aktivieren",
      tools: "Tools des Connectors {{name}}",
      edit: "Connector {{name}} bearbeiten",
      toolsTitle: "Tools",
      editTitle: "Connector bearbeiten",
      remove: "Connector {{name}} entfernen",
      removeTitle: "Connector löschen",
      deleteTitle: "{{name}} löschen?",
      deleteButton: "Connector löschen",
      headerLabel: "{{title}}, {{detail}}",
      globalTitle: "Alle Chats",
      globalDetail: "Jedes Projekt und jeder allgemeine Chat",
      projectTitle: "Dieses Projekt",
      projectDetail: "Nur Chats in diesem Projekt",
      sharedTitle: "Allgemeine Chats",
      sharedDetail: "Nur Chats außerhalb von Projekten",
      awaitsIdleChat: "Startet, sobald der laufende Chat fertig ist",
      needsSignIn: "Anmeldung nötig",
      signInUnavailable: "Gespeicherte Anmeldung nicht verfügbar",
      signInAgain: "Erneut anmelden",
      listLabel: "Connectors",
      deleteMessageGlobal:
        "Das entfernt den Connector aus allen Chats, widerruft eine gespeicherte Anmeldung und lädt seine Tools neu.",
      deleteMessageProject:
        "Das entfernt den Connector aus diesem Projekt, widerruft eine gespeicherte Anmeldung und lädt seine Tools neu.",
      menuEdit: "Bearbeiten…",
      menuTools: "Tools…",
      menuDelete: "Löschen…"
    },
    project: {
      title: "In diesem Projekt",
      offInApp: "In der App aus",
      add: "Für dieses Projekt hinzufügen"
    },
    view: {
      loadFailed: "Connectors konnten nicht geladen werden",
      enableFailed: "{{name}} konnte nicht aktiviert werden",
      disableFailed: "{{name}} konnte nicht deaktiviert werden",
      updateFailed: "{{name}} konnte nicht aktualisiert werden",
      reconnectFailed: "{{name}} konnte nicht neu verbunden werden",
      pasteFirst: "Füge zuerst ein gültiges Connector-JSON ein.",
      rejected: "Die Runtime hat die Connector-Definition abgelehnt",
      updateServerFailed: "Der Connector konnte nicht aktualisiert werden",
      toolsFailed: "Tools für {{name}} konnten nicht aktualisiert werden",
      addFailed: "Der Connector konnte nicht hinzugefügt werden",
      removeFailed: "{{name}} konnte nicht entfernt werden",
      enabled_one: "{{count}} aktiviert",
      enabled_other: "{{count}} aktiviert",
      total_one: "{{count}} insgesamt",
      total_other: "{{count}} insgesamt",
      addServer: "Eigenen Connector hinzufügen",
      emptyTitle: "Noch keine eigenen Connectors",
      emptyText:
        "Füge einen Connector hinzu, und Mokun kann ihn nutzen, sobald eine Aufgabe ihn braucht."
    },
    editor: {
      toolsTitle: "Tools von {{name}}",
      editTitle: "{{name}} bearbeiten",
      bundledSubtitle:
        "Schalte Tools aus, die dieser integrierte Connector dem Modell nicht anbieten soll.",
      editSubtitle:
        "Passe das MCP-Server-JSON des Connectors an. Deaktiviere Tools, die das Modell nicht sehen soll.",
      notConnected:
        "Mokun konnte keine Verbindung zu diesem Connector herstellen, daher können seine Tools noch nicht aufgelistet werden. Prüfe den Befehl oder die URL und verbinde dann neu oder schalte den Connector aus und wieder ein.",
      enableToList:
        "Aktiviere und verbinde diesen Connector, um seine Tools aufzulisten, und schalte dann die aus, die du nicht brauchst.",
      close: "Editor schließen",
      storedEnv: "Umgebungsvariablen",
      storedHeaders: "Header",
      storedKept: "Mit dem Connector gespeichert und beim Speichern beibehalten.",
      storedRemoved:
        "Adresse oder Programm sind jetzt anders, deshalb werden diese Werte beim Speichern entfernt.",
      jsonLabel: "Connector-JSON bearbeiten",
      tools: "Tools",
      reconnectLabel: "Connector {{name}} neu verbinden",
      reconnectTitle: "Connector neu verbinden",
      reconnect: "Neu verbinden",
      startInProject: "Im Projektordner starten",
      startInProjectHint:
        "Nur für Connectors, die das Projekt als Arbeitsordner brauchen. Dateien im Projekt können dann beeinflussen, wie der Connector startet.",
      toolToggle: "Tool {{tool}} von {{server}} aktivieren",
      saveLabel: "Connector speichern",
      saving: "Wird gespeichert…",
      save: "Speichern"
    }
  },
  es: {
    page: {
      title: "Conectores",
      description:
        "Apps y servicios que Mokun puede usar, como tu calendario, una base de datos o tu gestor de incidencias. Disponibles en todos los chats; un proyecto puede añadir los suyos o desactivarlos."
    },
    validation: {
      invalidJson: "JSON no válido",
      expectedMap: "Se esperaba un objeto con un mapa «mcpServers»",
      noServers: "No hay servidores en mcpServers"
    },
    probe: {
      failed: "No se pudo probar el conector"
    },
    trust: {
      title: "Los conectores del proyecto necesitan tu aprobación",
      pending_one: "{{count}} conector espera tu aprobación para que Mokun pueda iniciarlo.",
      pending_many:
        "{{count}} de servidores esperan tu aprobación para que Mokun pueda iniciarlos.",
      pending_other: "{{count}} conectores esperan tu aprobación para que Mokun pueda iniciarlos.",
      reviewLabel: "Revisar conectores pendientes",
      review: "Revisar"
    },
    add: {
      title: "Añadir conector personalizado",
      hint: "Pega una URL de servidor, un comando o enlace de instalación, o JSON de MCP.",
      jsonLabel: "JSON del conector que se añadirá",
      addLabel: "Añadir conector",
      adding: "Añadiendo…",
      add: "Añadir",
      testLabel: "Probar conexión",
      testTitle:
        "Comprobar la accesibilidad, el inicio de sesión y la compatibilidad con OAuth sin guardar nada",
      testing: "Probando…",
      test: "Probar conexión",
      globalToggle: "Guardar para todos los chats",
      allWorkspaces: "Todos los chats",
      thisWorkspace: "Este proyecto",
      resultLabel: "Resultado de la prueba de conexión",
      close: "Cerrar"
    },
    connectors: {
      label: "Listos para usar",
      title: "Listos para usar",
      subtitle:
        "Conectar abre el inicio de sesión del propio servicio en tu navegador. Después, Mokun lo usa cuando una tarea lo necesita.",
      connectedLabel: "{{name}} conectado",
      connected: "Conectado",
      addLabel: "Añadir conector {{name}}",
      addTitle:
        "Añadir este conector para todos los chats e iniciar sesión cuando Mokun se conecte",
      connecting: "Conectando…",
      connect: "Conectar"
    },
    rows: {
      badgeCode: "CODE",
      badgeBundled: "INTEGRADO",
      badgeGlobal: "TODOS LOS CHATS",
      badgeProject: "ESTE PROYECTO",
      badgeShared: "CHATS GENERALES",
      bundledServer: "Conector integrado",
      configuredServer: "Conector personalizado",
      enable: "Activar conector {{name}}",
      tools: "Herramientas del conector {{name}}",
      edit: "Editar conector {{name}}",
      toolsTitle: "Herramientas",
      editTitle: "Editar conector",
      remove: "Quitar conector {{name}}",
      removeTitle: "Eliminar conector",
      deleteTitle: "¿Eliminar {{name}}?",
      deleteButton: "Eliminar conector",
      headerLabel: "{{title}}, {{detail}}",
      globalTitle: "Todos los chats",
      globalDetail: "Todos los proyectos y chats generales",
      projectTitle: "Este proyecto",
      projectDetail: "Solo los chats de este proyecto",
      sharedTitle: "Chats generales",
      sharedDetail: "Solo los chats fuera de proyectos",
      awaitsIdleChat: "Se inicia cuando termina el chat en curso",
      needsSignIn: "Requiere iniciar sesión",
      signInUnavailable: "Inicio de sesión guardado no disponible",
      signInAgain: "Iniciar sesión de nuevo",
      listLabel: "Conectores",
      deleteMessageGlobal:
        "Esto quita el conector de todos los chats, revoca cualquier inicio de sesión guardado y recarga sus herramientas.",
      deleteMessageProject:
        "Esto quita el conector de este proyecto, revoca cualquier inicio de sesión guardado y recarga sus herramientas.",
      menuEdit: "Editar…",
      menuTools: "Herramientas…",
      menuDelete: "Eliminar…"
    },
    project: {
      title: "En este proyecto",
      offInApp: "Desactivado en la app",
      add: "Añadir para este proyecto"
    },
    view: {
      loadFailed: "No se pudieron cargar los conectores",
      enableFailed: "No se pudo activar {{name}}",
      disableFailed: "No se pudo desactivar {{name}}",
      updateFailed: "No se pudo actualizar {{name}}",
      reconnectFailed: "No se pudo reconectar {{name}}",
      pasteFirst: "Primero pega un JSON de conector válido.",
      rejected: "El runtime rechazó la definición del conector",
      updateServerFailed: "No se pudo actualizar el conector",
      toolsFailed: "No se pudieron actualizar las herramientas de {{name}}",
      addFailed: "No se pudo añadir el conector",
      removeFailed: "No se pudo quitar {{name}}",
      enabled_one: "{{count}} activado",
      enabled_many: "{{count}} de activados",
      enabled_other: "{{count}} activados",
      total_one: "{{count}} en total",
      total_many: "{{count}} de servidores en total",
      total_other: "{{count}} en total",
      addServer: "Añadir conector personalizado",
      emptyTitle: "Aún no hay conectores personalizados",
      emptyText: "Añade un conector y Mokun podrá usarlo cuando una tarea lo necesite."
    },
    editor: {
      toolsTitle: "Herramientas de {{name}}",
      editTitle: "Editar {{name}}",
      bundledSubtitle:
        "Desactiva las herramientas que este conector integrado no debe mostrar al modelo.",
      editSubtitle:
        "Ajusta el JSON del servidor MCP del conector. Desactiva las herramientas que no quieras que vea el modelo.",
      notConnected:
        "Mokun no pudo conectarse a este conector, así que aún no se pueden listar sus herramientas. Comprueba el comando o la URL y vuelve a conectar, o desactiva y activa el conector.",
      enableToList:
        "Activa y conecta este conector para ver sus herramientas y luego desactiva las que no necesites.",
      close: "Cerrar editor",
      storedEnv: "Variables de entorno",
      storedHeaders: "Encabezados",
      storedKept: "Se guardan con el conector y se conservan al guardar.",
      storedRemoved:
        "La dirección o el programa cambió, así que estos valores se eliminan al guardar.",
      jsonLabel: "Editar JSON del conector",
      tools: "Herramientas",
      reconnectLabel: "Reconectar conector {{name}}",
      reconnectTitle: "Reconectar conector",
      reconnect: "Reconectar",
      startInProject: "Iniciar en la carpeta del proyecto",
      startInProjectHint:
        "Solo para conectores que necesitan el proyecto como carpeta de trabajo. Los archivos del proyecto pueden entonces influir en cómo se inicia el conector.",
      toolToggle: "Activar herramienta {{tool}} de {{server}}",
      saveLabel: "Guardar conector",
      saving: "Guardando…",
      save: "Guardar"
    }
  },
  fr: {
    page: {
      title: "Connecteurs",
      description:
        "Applications et services que Mokun peut utiliser, comme votre agenda, une base de données ou votre outil de suivi des tickets. Disponibles dans tous les chats ; un projet peut ajouter les siens ou les désactiver."
    },
    validation: {
      invalidJson: "JSON non valide",
      expectedMap: "Un objet avec une table « mcpServers » est attendu",
      noServers: "Aucun serveur dans mcpServers"
    },
    probe: {
      failed: "Impossible de tester le connecteur"
    },
    trust: {
      title: "Les connecteurs du projet doivent être approuvés",
      pending_one:
        "{{count}} connecteur attend votre approbation avant que Mokun puisse le démarrer.",
      pending_many:
        "{{count}} de serveurs attendent votre approbation avant que Mokun puisse les démarrer.",
      pending_other:
        "{{count}} connecteurs attendent votre approbation avant que Mokun puisse les démarrer.",
      reviewLabel: "Examiner les connecteurs en attente",
      review: "Examiner"
    },
    add: {
      title: "Ajouter un connecteur personnalisé",
      hint: "Collez une URL de serveur, une commande ou un lien d’installation, ou du JSON MCP.",
      jsonLabel: "JSON du connecteur à ajouter",
      addLabel: "Ajouter le connecteur",
      adding: "Ajout…",
      add: "Ajouter",
      testLabel: "Tester la connexion",
      testTitle:
        "Vérifier l’accessibilité, la connexion et la prise en charge d’OAuth sans rien enregistrer",
      testing: "Test…",
      test: "Tester la connexion",
      globalToggle: "Enregistrer pour tous les chats",
      allWorkspaces: "Tous les chats",
      thisWorkspace: "Ce projet",
      resultLabel: "Résultat du test de connexion",
      close: "Fermer"
    },
    connectors: {
      label: "Prêts à l’emploi",
      title: "Prêts à l’emploi",
      subtitle:
        "Connecter ouvre la connexion du service dans votre navigateur. Mokun l’utilise ensuite quand une tâche en a besoin.",
      connectedLabel: "{{name}} connecté",
      connected: "Connecté",
      addLabel: "Ajouter le connecteur {{name}}",
      addTitle:
        "Ajouter ce connecteur pour tous les chats, puis vous connecter lorsque Mokun s’y connecte",
      connecting: "Connexion…",
      connect: "Connecter"
    },
    rows: {
      badgeCode: "CODE",
      badgeBundled: "INTÉGRÉ",
      badgeGlobal: "TOUS LES CHATS",
      badgeProject: "CE PROJET",
      badgeShared: "CHATS GÉNÉRAUX",
      bundledServer: "Connecteur intégré",
      configuredServer: "Connecteur personnalisé",
      enable: "Activer le connecteur {{name}}",
      tools: "Outils du connecteur {{name}}",
      edit: "Modifier le connecteur {{name}}",
      toolsTitle: "Outils",
      editTitle: "Modifier le connecteur",
      remove: "Retirer le connecteur {{name}}",
      removeTitle: "Supprimer le connecteur",
      deleteTitle: "Supprimer {{name}} ?",
      deleteButton: "Supprimer le connecteur",
      headerLabel: "{{title}}, {{detail}}",
      globalTitle: "Tous les chats",
      globalDetail: "Chaque projet et chat général",
      projectTitle: "Ce projet",
      projectDetail: "Seulement les chats de ce projet",
      sharedTitle: "Chats généraux",
      sharedDetail: "Seulement les chats hors projet",
      awaitsIdleChat: "Démarre à la fin du chat en cours",
      needsSignIn: "Connexion requise",
      signInUnavailable: "Connexion enregistrée indisponible",
      signInAgain: "Se reconnecter",
      listLabel: "Connecteurs",
      deleteMessageGlobal:
        "Cela retire le connecteur de tous les chats, révoque toute connexion enregistrée et recharge ses outils.",
      deleteMessageProject:
        "Cela retire le connecteur de ce projet, révoque toute connexion enregistrée et recharge ses outils.",
      menuEdit: "Modifier…",
      menuTools: "Outils…",
      menuDelete: "Supprimer…"
    },
    project: {
      title: "Dans ce projet",
      offInApp: "Désactivé dans l’app",
      add: "Ajouter pour ce projet"
    },
    view: {
      loadFailed: "Impossible de charger les connecteurs",
      enableFailed: "Impossible d’activer {{name}}",
      disableFailed: "Impossible de désactiver {{name}}",
      updateFailed: "Impossible de mettre à jour {{name}}",
      reconnectFailed: "Impossible de reconnecter {{name}}",
      pasteFirst: "Collez d’abord un JSON de connecteur valide.",
      rejected: "Le runtime a refusé la définition du connecteur",
      updateServerFailed: "Impossible de mettre à jour le connecteur",
      toolsFailed: "Impossible de mettre à jour les outils de {{name}}",
      addFailed: "Impossible d’ajouter le connecteur",
      removeFailed: "Impossible de retirer {{name}}",
      enabled_one: "{{count}} activé",
      enabled_many: "{{count}} d’activés",
      enabled_other: "{{count}} activés",
      total_one: "{{count}} au total",
      total_many: "{{count}} de serveurs au total",
      total_other: "{{count}} au total",
      addServer: "Ajouter un connecteur personnalisé",
      emptyTitle: "Aucun connecteur personnalisé pour l’instant",
      emptyText: "Ajoutez un connecteur et Mokun pourra l’utiliser dès qu’une tâche en a besoin."
    },
    editor: {
      toolsTitle: "Outils de {{name}}",
      editTitle: "Modifier {{name}}",
      bundledSubtitle:
        "Désactivez les outils que ce connecteur intégré ne doit pas exposer au modèle.",
      editSubtitle:
        "Ajustez le JSON du serveur MCP du connecteur. Désactivez les outils que le modèle ne doit pas voir.",
      notConnected:
        "Mokun n’a pas pu se connecter à ce connecteur, ses outils ne peuvent donc pas encore être listés. Vérifiez la commande ou l’URL, puis reconnectez-vous ou désactivez puis réactivez le connecteur.",
      enableToList:
        "Activez et connectez ce connecteur pour lister ses outils, puis désactivez ceux dont vous n’avez pas besoin.",
      close: "Fermer l’éditeur",
      storedEnv: "Variables d’environnement",
      storedHeaders: "En-têtes",
      storedKept: "Enregistrés avec le connecteur et conservés à l’enregistrement.",
      storedRemoved:
        "L’adresse ou le programme a changé\u00a0: ces valeurs sont supprimées à l’enregistrement.",
      jsonLabel: "Modifier le JSON du connecteur",
      tools: "Outils",
      reconnectLabel: "Reconnecter le connecteur {{name}}",
      reconnectTitle: "Reconnecter le connecteur",
      reconnect: "Reconnecter",
      startInProject: "Démarrer dans le dossier du projet",
      startInProjectHint:
        "Réservé aux connecteurs qui ont besoin du projet comme dossier de travail. Les fichiers du projet peuvent alors influencer le démarrage du connecteur.",
      toolToggle: "Activer l’outil {{tool}} de {{server}}",
      saveLabel: "Enregistrer le connecteur",
      saving: "Enregistrement…",
      save: "Enregistrer"
    }
  },
  "zh-Hans": {
    page: {
      title: "连接器",
      description:
        "Mokun 可以使用的应用和服务，例如你的日历、数据库或问题追踪器。在每个聊天中可用；项目可以添加自己的连接器，或将其关闭。"
    },
    validation: {
      invalidJson: "不是有效的 JSON",
      expectedMap: "应为包含“mcpServers”映射的对象",
      noServers: "mcpServers 中没有服务器"
    },
    probe: {
      failed: "无法测试连接器"
    },
    trust: {
      title: "需要你信任项目的连接器",
      pending_other: "{{count}} 个连接器正在等待你的批准，之后 Mokun 才能启动它们。",
      reviewLabel: "审查待处理的连接器",
      review: "审查"
    },
    add: {
      title: "添加自定义连接器",
      hint: "粘贴服务器 URL、安装命令或链接，或 MCP JSON。",
      jsonLabel: "要添加的连接器 JSON",
      addLabel: "添加连接器",
      adding: "正在添加…",
      add: "添加",
      testLabel: "测试连接",
      testTitle: "检查可达性、登录和 OAuth 支持，不保存任何内容",
      testing: "正在测试…",
      test: "测试连接",
      globalToggle: "为所有聊天保存",
      allWorkspaces: "所有聊天",
      thisWorkspace: "此项目",
      resultLabel: "连接测试结果",
      close: "关闭"
    },
    connectors: {
      label: "现成可用",
      title: "现成可用",
      subtitle: "“连接”会在浏览器中打开该服务自己的登录页面。之后，任务需要时 Mokun 会使用它。",
      connectedLabel: "{{name}} 已连接",
      connected: "已连接",
      addLabel: "添加连接器 {{name}}",
      addTitle: "为所有聊天添加此连接器，并在 Mokun 连接时登录",
      connecting: "正在连接…",
      connect: "连接"
    },
    rows: {
      badgeCode: "CODE",
      badgeBundled: "内置",
      badgeGlobal: "所有聊天",
      badgeProject: "此项目",
      badgeShared: "通用聊天",
      bundledServer: "内置连接器",
      configuredServer: "自定义连接器",
      enable: "启用连接器 {{name}}",
      tools: "连接器 {{name}} 的工具",
      edit: "编辑连接器 {{name}}",
      toolsTitle: "工具",
      editTitle: "编辑连接器",
      remove: "移除连接器 {{name}}",
      removeTitle: "删除连接器",
      deleteTitle: "删除 {{name}}？",
      deleteButton: "删除连接器",
      headerLabel: "{{title}}，{{detail}}",
      globalTitle: "所有聊天",
      globalDetail: "每个项目和通用聊天",
      projectTitle: "此项目",
      projectDetail: "仅此项目中的聊天",
      sharedTitle: "通用聊天",
      sharedDetail: "仅项目之外的聊天",
      awaitsIdleChat: "将在正在运行的聊天结束后启动",
      needsSignIn: "需要登录",
      signInUnavailable: "已保存的登录不可用",
      signInAgain: "重新登录",
      listLabel: "连接器",
      deleteMessageGlobal: "这会从所有聊天中移除此连接器，撤销已保存的登录，并重新加载其工具。",
      deleteMessageProject: "这会从此项目中移除此连接器，撤销已保存的登录，并重新加载其工具。",
      menuEdit: "编辑…",
      menuTools: "工具…",
      menuDelete: "删除…"
    },
    project: {
      title: "在此项目中",
      offInApp: "在应用中已关闭",
      add: "为此项目添加"
    },
    view: {
      loadFailed: "无法加载连接器",
      enableFailed: "无法启用 {{name}}",
      disableFailed: "无法停用 {{name}}",
      updateFailed: "无法更新 {{name}}",
      reconnectFailed: "无法重新连接 {{name}}",
      pasteFirst: "请先粘贴有效的连接器 JSON。",
      rejected: "运行时拒绝了该连接器定义",
      updateServerFailed: "无法更新该连接器",
      toolsFailed: "无法更新 {{name}} 的工具",
      addFailed: "无法添加该连接器",
      removeFailed: "无法移除 {{name}}",
      enabled_other: "已启用 {{count}} 个",
      total_other: "共 {{count}} 个",
      addServer: "添加自定义连接器",
      emptyTitle: "暂无自定义连接器",
      emptyText: "添加一个连接器，任务需要时 Mokun 就能使用它。"
    },
    editor: {
      toolsTitle: "{{name}} 的工具",
      editTitle: "编辑 {{name}}",
      bundledSubtitle: "关闭此内置连接器不应向模型公开的工具。",
      editSubtitle: "调整连接器的 MCP 服务器 JSON。停用你不希望模型看到的工具。",
      notConnected:
        "Mokun 无法连接到此连接器，因此暂时无法列出其工具。请检查命令或 URL，然后重新连接，或将连接器关闭后再打开。",
      enableToList: "启用并连接此连接器以列出其工具，然后关闭不需要的工具。",
      close: "关闭编辑器",
      storedEnv: "环境变量",
      storedHeaders: "请求头",
      storedKept: "已随此连接器存储，保存时会保留。",
      storedRemoved: "地址或程序已更改，因此保存时会移除这些值。",
      jsonLabel: "编辑连接器 JSON",
      tools: "工具",
      reconnectLabel: "重新连接连接器 {{name}}",
      reconnectTitle: "重新连接连接器",
      reconnect: "重新连接",
      startInProject: "在项目文件夹中启动",
      startInProjectHint:
        "仅适用于需要以项目作为工作文件夹的连接器。这样项目中的文件可能会影响连接器的启动方式。",
      toolToggle: "启用 {{server}} 的工具 {{tool}}",
      saveLabel: "保存连接器",
      saving: "正在保存…",
      save: "保存"
    }
  },
  ja: {
    page: {
      title: "コネクタ",
      description:
        "カレンダー、データベース、課題管理ツールなど、Mokun が使えるアプリとサービスです。すべてのチャットで使えます。プロジェクトは独自のものを追加したり、オフにしたりできます。"
    },
    validation: {
      invalidJson: "有効な JSON ではありません",
      expectedMap: "「mcpServers」マップを含むオブジェクトが必要です",
      noServers: "mcpServers にサーバがありません"
    },
    probe: {
      failed: "コネクタをテストできませんでした"
    },
    trust: {
      title: "プロジェクトのコネクタには承認が必要です",
      pending_other: "{{count}} 件のコネクタが、Mokun が起動する前の承認を待っています。",
      reviewLabel: "保留中のコネクタを確認",
      review: "確認"
    },
    add: {
      title: "カスタムコネクタを追加",
      hint: "サーバの URL、インストールコマンドやリンク、または MCP の JSON を貼り付けてください。",
      jsonLabel: "追加するコネクタの JSON",
      addLabel: "コネクタを追加",
      adding: "追加中…",
      add: "追加",
      testLabel: "接続をテスト",
      testTitle: "何も保存せずに、到達性・サインイン・OAuth 対応を確認します",
      testing: "テスト中…",
      test: "接続をテスト",
      globalToggle: "すべてのチャットに保存",
      allWorkspaces: "すべてのチャット",
      thisWorkspace: "このプロジェクト",
      resultLabel: "接続テストの結果",
      close: "閉じる"
    },
    connectors: {
      label: "すぐに使える",
      title: "すぐに使える",
      subtitle:
        "「接続」でサービス自身のログインがブラウザで開きます。その後は、作業で必要になったときに Mokun が使います。",
      connectedLabel: "{{name}} に接続済み",
      connected: "接続済み",
      addLabel: "コネクタ {{name}} を追加",
      addTitle: "このコネクタをすべてのチャットに追加し、Mokun の接続時にサインインします",
      connecting: "接続中…",
      connect: "接続"
    },
    rows: {
      badgeCode: "CODE",
      badgeBundled: "内蔵",
      badgeGlobal: "すべてのチャット",
      badgeProject: "このプロジェクト",
      badgeShared: "一般チャット",
      bundledServer: "内蔵コネクタ",
      configuredServer: "カスタムコネクタ",
      enable: "コネクタ {{name}} を有効にする",
      tools: "コネクタ {{name}} のツール",
      edit: "コネクタ {{name}} を編集",
      toolsTitle: "ツール",
      editTitle: "コネクタを編集",
      remove: "コネクタ {{name}} を削除",
      removeTitle: "コネクタを削除",
      deleteTitle: "{{name}} を削除しますか？",
      deleteButton: "コネクタを削除",
      headerLabel: "{{title}}、{{detail}}",
      globalTitle: "すべてのチャット",
      globalDetail: "すべてのプロジェクトと一般チャット",
      projectTitle: "このプロジェクト",
      projectDetail: "このプロジェクトのチャットのみ",
      sharedTitle: "一般チャット",
      sharedDetail: "プロジェクト外のチャットのみ",
      awaitsIdleChat: "実行中のチャットが終わると開始します",
      needsSignIn: "サインインが必要",
      signInUnavailable: "保存済みのサインインを使用できません",
      signInAgain: "もう一度サインイン",
      listLabel: "コネクタ",
      deleteMessageGlobal:
        "すべてのチャットからこのコネクタを削除し、保存済みのサインインを取り消して、ツールを再読み込みします。",
      deleteMessageProject:
        "このプロジェクトからコネクタを削除し、保存済みのサインインを取り消して、ツールを再読み込みします。",
      menuEdit: "編集…",
      menuTools: "ツール…",
      menuDelete: "削除…"
    },
    project: {
      title: "このプロジェクトで",
      offInApp: "アプリでオフ",
      add: "このプロジェクト用に追加"
    },
    view: {
      loadFailed: "コネクタを読み込めませんでした",
      enableFailed: "{{name}} を有効にできませんでした",
      disableFailed: "{{name}} を無効にできませんでした",
      updateFailed: "{{name}} を更新できませんでした",
      reconnectFailed: "{{name}} に再接続できませんでした",
      pasteFirst: "まず有効なコネクタの JSON を貼り付けてください。",
      rejected: "ランタイムがコネクタ定義を拒否しました",
      updateServerFailed: "コネクタを更新できませんでした",
      toolsFailed: "{{name}} のツールを更新できませんでした",
      addFailed: "コネクタを追加できませんでした",
      removeFailed: "{{name}} を削除できませんでした",
      enabled_other: "{{count}} 件が有効",
      total_other: "合計 {{count}} 件",
      addServer: "カスタムコネクタを追加",
      emptyTitle: "カスタムコネクタはまだありません",
      emptyText: "コネクタを追加すると、作業で必要になったときに Mokun が使えるようになります。"
    },
    editor: {
      toolsTitle: "{{name}} のツール",
      editTitle: "{{name}} を編集",
      bundledSubtitle: "この内蔵コネクタがモデルに公開すべきでないツールをオフにします。",
      editSubtitle:
        "コネクタの MCP サーバ JSON を調整します。モデルに見せたくないツールは無効にしてください。",
      notConnected:
        "Mokun がこのコネクタに接続できなかったため、ツールの一覧をまだ取得できません。コマンドまたは URL を確認してから、再接続するか、コネクタをオフにして再度オンにしてください。",
      enableToList:
        "このコネクタを有効にして接続するとツールが一覧表示されます。不要なものはオフにしてください。",
      close: "エディタを閉じる",
      storedEnv: "環境変数",
      storedHeaders: "ヘッダー",
      storedKept: "このコネクタに保存されていて、保存しても残ります。",
      storedRemoved: "アドレスまたはプログラムが変わったため、これらの値は保存時に削除されます。",
      jsonLabel: "コネクタの JSON を編集",
      tools: "ツール",
      reconnectLabel: "コネクタ {{name}} に再接続",
      reconnectTitle: "コネクタに再接続",
      reconnect: "再接続",
      startInProject: "プロジェクトフォルダで起動",
      startInProjectHint:
        "プロジェクトを作業フォルダとして必要とするコネクタ向けです。プロジェクト内のファイルがコネクタの起動方法に影響する可能性があります。",
      toolToggle: "{{server}} のツール {{tool}} を有効にする",
      saveLabel: "コネクタを保存",
      saving: "保存中…",
      save: "保存"
    }
  }
};
