/** Shell & security, for the app and for a project: commands, what is always allowed, rules, hooks. */

import type { SectionCatalogs } from "../section.js";

const en = {
  title: "Shell commands",
  appSettings: "App settings",
  onlyHere: "Only in this project",
  useAppSetting: "Use the app setting",
  chatNote: "In chat projects the app’s setting always applies.",
  loadFailed: "Failed to load settings: {{error}}",
  saveFailed: "Failed to save: {{error}}",
  sandbox: {
    title: "Sandbox",
    prefer: "When available",
    require: "Always",
    off: "Off",
    enforced: "Always on in this app",
    active: "Active on {{device}}"
  },
  status: {
    fullAccess: "Commands have full access.",
    fullAccessAsks: "Commands have full access. Mokun asks before new commands.",
    unavailableRefuses: "Not available here. Mokun runs no commands.",
    unavailableFullAccess: "Not available here. Commands have full access.",
    unavailableAsks: "Not available here. Mokun asks before new commands."
  },
  internet: {
    title: "Internet access",
    infoMacos:
      "Off: package registries such as npm, pip and cargo stay reachable, and so do services on this computer. Nothing else is.",
    infoLinux:
      "Off: package registries such as npm, pip and cargo stay reachable. Nothing else is, including services on this computer.",
    infoWindows:
      "Off: nothing on the internet is reachable, including package registries such as npm, pip and cargo."
  },
  localServers: {
    title: "Local servers",
    info: "Commands may start a dev server. One that listens on all interfaces is reachable from your network."
  },
  docker: {
    title: "Docker",
    infoMacos:
      "Gives commands full access to the Docker service. Off: Mokun asks before every Docker command.",
    infoLinux:
      "Gives commands access to a rootless Docker service of your session. A system-wide one is reachable with or without this switch."
  },
  files: {
    title: "Project files",
    canChange: "Can be changed",
    readOnly: "Read-only"
  },
  npm: {
    title: "Block npm install scripts",
    info: "Packages can run their own code while they install. With this on, they do not."
  },
  overrides: {
    title: "Projects with their own setting",
    sandboxOff: "Sandbox off",
    sandboxPrefer: "Sandbox when available",
    sandboxRequire: "Sandbox always",
    internetOn: "Internet access on",
    internetOff: "Internet access off",
    serversOn: "Local servers on",
    serversOff: "Local servers off",
    runsAll: "Runs every command without asking",
    asks: "Asks before new commands"
  },
  autoApprove: {
    section: "Exception",
    title: "Run every command without asking",
    warningApp:
      "In all projects, Mokun only asks about risky commands such as rm -rf. A plain rm deletes without asking.",
    warningProject:
      "Mokun only asks about risky commands such as rm -rf. A plain rm deletes without asking."
  },
  grants: {
    title: "Always allowed",
    cleanUp: "Clean up…",
    cleanUpTitle: "Clean up entries",
    placeholder: "Command, e.g. npm test",
    allow: "Allow",
    search: "Search",
    show: "Show",
    empty: "Nothing yet. “Always” in a question adds it here.",
    nothingFound: "Nothing found",
    everywhere: "Allowed in all projects",
    shipped: "Reading commands like ls and grep run inside a project without asking.",
    sandboxHint: "While the sandbox is active, most commands also run without an entry.",
    remove: "Remove {{entry}}",
    removeCount: "Remove {{amount}}",
    removed_one: "{{count}} entry removed",
    removed_other: "{{count}} entries removed",
    undo: "Undo",
    loadFailed: "The list could not be loaded: {{error}}",
    removeFailed: "The entry could not be removed: {{error}}",
    addFailed: "Failed to add command: {{error}}",
    filter: {
      all: "All",
      commands: "Commands",
      folders: "Folders",
      access: "Access",
      connectors: "Connectors",
      websites: "Websites"
    },
    detail: {
      read: "Read",
      readWrite: "Read and write",
      internet: "Internet",
      credential: "Credential file",
      viewOnly: "View only",
      viewOperate: "View and operate",
      generalChats: "Only in general chats",
      outsideProjects: "Also outside projects"
    },
    cleanup: {
      unusable: "never applies",
      coveredBy: "included in “{{entry}}”",
      covered: "included in other entries"
    }
  },
  rules: {
    section: "Rules",
    title: "Permission rules",
    defaultMode: "Default mode",
    ignored: "No effect: only the app can allow",
    order: "Deny wins over ask, ask wins over allow.",
    placeholder: "Rule, e.g. Bash(git push:*) or Read(./secrets/**)",
    kind: "Kind",
    editedInFile: "Edited in its own file",
    readOnly: "Read-only rule",
    loadFailed: "Failed to load permission rules: {{error}}"
  },
  hooks: {
    title: "Hooks",
    project: "Project",
    runAll: "Run hooks in this project",
    runAllDetail:
      "Commands that run on their own while the agent works, such as a check before every shell command.",
    managed: "From your organization",
    user: "Yours, in every project",
    setup: "From an imported setup",
    skills: "Skills",
    allow: "Allow hooks",
    untrusted: "These do not run until you allow them.",
    changed: "Changed since you allowed them, so they do not run.",
    stopSkill: "Stop this skill's hooks in this project",
    skipped: "Not supported, so never run: {{names}}",
    editJson: "Edit as JSON…",
    done: "Done",
    moment: {
      SessionStart: "When a chat starts",
      UserPromptSubmit: "With every message you send",
      PreToolUse: "Before a tool runs",
      PostToolUse: "After a tool has run",
      PostToolUseFailure: "After a tool has failed",
      PostToolBatch: "After several tools have run",
      Stop: "When an answer is finished",
      PreCompact: "Before a long chat is summarized",
      Notification: "When Mokun needs you",
      SubagentStop: "When a sub-agent is finished",
      SessionEnd: "When a chat ends"
    }
  }
} as const;

export const shellSecurity: SectionCatalogs<typeof en> = {
  en,
  de: {
    title: "Shell-Befehle",
    appSettings: "App-Einstellungen",
    onlyHere: "Nur in diesem Projekt",
    useAppSetting: "Einstellung der App nutzen",
    chatNote: "In Chat-Projekten gilt immer die Einstellung der App.",
    loadFailed: "Einstellungen konnten nicht geladen werden: {{error}}",
    saveFailed: "Speichern fehlgeschlagen: {{error}}",
    sandbox: {
      title: "Sandbox",
      prefer: "Wenn verfügbar",
      require: "Immer",
      off: "Aus",
      enforced: "In dieser App immer an",
      active: "Aktiv auf {{device}}"
    },
    status: {
      fullAccess: "Befehle haben vollen Zugriff.",
      fullAccessAsks: "Befehle haben vollen Zugriff. Mokun fragt vor neuen Befehlen.",
      unavailableRefuses: "Hier nicht verfügbar. Mokun führt keine Befehle aus.",
      unavailableFullAccess: "Hier nicht verfügbar. Befehle haben vollen Zugriff.",
      unavailableAsks: "Hier nicht verfügbar. Mokun fragt vor neuen Befehlen."
    },
    internet: {
      title: "Internetzugriff",
      infoMacos:
        "Aus: Paketquellen wie npm, pip und cargo bleiben erreichbar, ebenso Dienste auf diesem Computer. Alles andere nicht.",
      infoLinux:
        "Aus: Paketquellen wie npm, pip und cargo bleiben erreichbar. Alles andere nicht, auch keine Dienste auf diesem Computer.",
      infoWindows:
        "Aus: Im Internet ist nichts erreichbar, auch keine Paketquellen wie npm, pip und cargo."
    },
    localServers: {
      title: "Lokale Server",
      info: "Befehle dürfen einen Dev-Server starten. Lauscht er auf allen Schnittstellen, ist er aus deinem Netzwerk erreichbar."
    },
    docker: {
      title: "Docker",
      infoMacos:
        "Gibt Befehlen vollen Zugriff auf den Docker-Dienst. Aus: Mokun fragt vor jedem Docker-Befehl.",
      infoLinux:
        "Gibt Befehlen Zugriff auf einen Docker-Dienst ohne Root-Rechte in deiner Sitzung. Ein systemweiter ist mit und ohne diesen Schalter erreichbar."
    },
    files: {
      title: "Projektdateien",
      canChange: "Änderbar",
      readOnly: "Schreibgeschützt"
    },
    npm: {
      title: "npm-Installationsskripte blockieren",
      info: "Pakete können beim Installieren eigenen Code ausführen. Ist das an, geschieht das nicht."
    },
    overrides: {
      title: "Projekte mit eigener Einstellung",
      sandboxOff: "Sandbox aus",
      sandboxPrefer: "Sandbox wenn verfügbar",
      sandboxRequire: "Sandbox immer",
      internetOn: "Internetzugriff an",
      internetOff: "Internetzugriff aus",
      serversOn: "Lokale Server an",
      serversOff: "Lokale Server aus",
      runsAll: "Führt jeden Befehl ohne Nachfrage aus",
      asks: "Fragt vor neuen Befehlen"
    },
    autoApprove: {
      section: "Ausnahme",
      title: "Jeden Befehl ohne Nachfrage ausführen",
      warningApp:
        "Mokun fragt in allen Projekten nur noch bei riskanten Befehlen wie rm -rf. Ein einfaches rm löscht ohne Nachfrage.",
      warningProject:
        "Mokun fragt nur noch bei riskanten Befehlen wie rm -rf. Ein einfaches rm löscht ohne Nachfrage."
    },
    grants: {
      title: "Dauerhaft erlaubt",
      cleanUp: "Aufräumen…",
      cleanUpTitle: "Freigaben aufräumen",
      placeholder: "Befehl, z. B. npm test",
      allow: "Erlauben",
      search: "Suche",
      show: "Anzeigen",
      empty: "Noch nichts. „Immer“ in einer Nachfrage trägt es hier ein.",
      nothingFound: "Nichts gefunden",
      everywhere: "In allen Projekten erlaubt",
      shipped: "Lesebefehle wie ls und grep laufen im Projekt ohne Nachfrage.",
      sandboxHint: "Solange die Sandbox aktiv ist, laufen die meisten Befehle auch ohne Eintrag.",
      remove: "{{entry}} entfernen",
      removeCount: "{{amount}} entfernen",
      removed_one: "{{count}} Freigabe entfernt",
      removed_other: "{{count}} Freigaben entfernt",
      undo: "Rückgängig",
      loadFailed: "Die Liste konnte nicht geladen werden: {{error}}",
      removeFailed: "Die Freigabe konnte nicht entfernt werden: {{error}}",
      addFailed: "Befehl konnte nicht hinzugefügt werden: {{error}}",
      filter: {
        all: "Alle",
        commands: "Befehle",
        folders: "Ordner",
        access: "Zugänge",
        connectors: "Connectors",
        websites: "Websites"
      },
      detail: {
        read: "Lesen",
        readWrite: "Lesen und schreiben",
        internet: "Internet",
        credential: "Zugangsdatei",
        viewOnly: "Nur ansehen",
        viewOperate: "Ansehen und bedienen",
        generalChats: "Nur in allgemeinen Chats",
        outsideProjects: "Auch außerhalb der Projekte"
      },
      cleanup: {
        unusable: "greift nie",
        coveredBy: "in „{{entry}}“ enthalten",
        covered: "in anderen Freigaben enthalten"
      }
    },
    rules: {
      section: "Regeln",
      title: "Berechtigungsregeln",
      defaultMode: "Standardmodus",
      ignored: "Wirkt nicht: Erlauben geht nur in der App",
      order: "Verweigern geht vor Nachfragen, Nachfragen geht vor Erlauben.",
      placeholder: "Regel, z. B. Bash(git push:*) oder Read(./secrets/**)",
      kind: "Art",
      editedInFile: "Wird in der eigenen Datei bearbeitet",
      readOnly: "Schreibgeschützte Regel",
      loadFailed: "Berechtigungsregeln konnten nicht geladen werden: {{error}}"
    },
    hooks: {
      title: "Hooks",
      project: "Projekt",
      runAll: "Hooks in diesem Projekt ausführen",
      runAllDetail:
        "Befehle, die von selbst laufen, während der Agent arbeitet, zum Beispiel eine Prüfung vor jedem Shell-Befehl.",
      managed: "Von deiner Organisation",
      user: "Deine, in jedem Projekt",
      setup: "Aus einem importierten Setup",
      skills: "Skills",
      allow: "Hooks erlauben",
      untrusted: "Sie laufen erst, wenn du sie erlaubst.",
      changed: "Geändert, seit du sie erlaubt hast. Deshalb laufen sie nicht.",
      stopSkill: "Hooks dieses Skills in diesem Projekt stoppen",
      skipped: "Nicht unterstützt, läuft daher nie: {{names}}",
      editJson: "Als JSON bearbeiten…",
      done: "Fertig",
      moment: {
        SessionStart: "Wenn ein Chat beginnt",
        UserPromptSubmit: "Bei jeder Nachricht, die du sendest",
        PreToolUse: "Bevor ein Tool läuft",
        PostToolUse: "Nachdem ein Tool gelaufen ist",
        PostToolUseFailure: "Nachdem ein Tool fehlgeschlagen ist",
        PostToolBatch: "Nachdem mehrere Tools gelaufen sind",
        Stop: "Wenn eine Antwort fertig ist",
        PreCompact: "Bevor ein langer Chat zusammengefasst wird",
        Notification: "Wenn Mokun dich braucht",
        SubagentStop: "Wenn ein Sub-Agent fertig ist",
        SessionEnd: "Wenn ein Chat endet"
      }
    }
  },
  es: {
    title: "Comandos de shell",
    appSettings: "Ajustes de la app",
    onlyHere: "Solo en este proyecto",
    useAppSetting: "Usar el ajuste de la app",
    chatNote: "En los proyectos de chat siempre se aplica el ajuste de la app.",
    loadFailed: "No se pudieron cargar los ajustes: {{error}}",
    saveFailed: "Error al guardar: {{error}}",
    sandbox: {
      title: "Sandbox",
      prefer: "Si está disponible",
      require: "Siempre",
      off: "Desactivada",
      enforced: "Siempre activa en esta app",
      active: "Activa en {{device}}"
    },
    status: {
      fullAccess: "Los comandos tienen acceso completo.",
      fullAccessAsks:
        "Los comandos tienen acceso completo. Mokun pregunta antes de comandos nuevos.",
      unavailableRefuses: "No disponible aquí. Mokun no ejecuta comandos.",
      unavailableFullAccess: "No disponible aquí. Los comandos tienen acceso completo.",
      unavailableAsks: "No disponible aquí. Mokun pregunta antes de comandos nuevos."
    },
    internet: {
      title: "Acceso a internet",
      infoMacos:
        "Desactivado: los registros de paquetes como npm, pip y cargo siguen accesibles, igual que los servicios de este equipo. Nada más.",
      infoLinux:
        "Desactivado: los registros de paquetes como npm, pip y cargo siguen accesibles. Nada más, tampoco los servicios de este equipo.",
      infoWindows:
        "Desactivado: no se puede acceder a nada en internet, tampoco a registros de paquetes como npm, pip y cargo."
    },
    localServers: {
      title: "Servidores locales",
      info: "Los comandos pueden iniciar un servidor de desarrollo. Si escucha en todas las interfaces, se puede acceder a él desde tu red."
    },
    docker: {
      title: "Docker",
      infoMacos:
        "Da a los comandos acceso completo al servicio de Docker. Desactivado: Mokun pregunta antes de cada comando de Docker.",
      infoLinux:
        "Da a los comandos acceso a un servicio de Docker sin root de tu sesión. A uno de todo el sistema se puede acceder con o sin este ajuste."
    },
    files: {
      title: "Archivos del proyecto",
      canChange: "Modificables",
      readOnly: "Solo lectura"
    },
    npm: {
      title: "Bloquear scripts de instalación de npm",
      info: "Los paquetes pueden ejecutar su propio código al instalarse. Con esto activado, no lo hacen."
    },
    overrides: {
      title: "Proyectos con ajuste propio",
      sandboxOff: "Sandbox desactivada",
      sandboxPrefer: "Sandbox si está disponible",
      sandboxRequire: "Sandbox siempre",
      internetOn: "Acceso a internet activado",
      internetOff: "Acceso a internet desactivado",
      serversOn: "Servidores locales activados",
      serversOff: "Servidores locales desactivados",
      runsAll: "Ejecuta cualquier comando sin preguntar",
      asks: "Pregunta antes de comandos nuevos"
    },
    autoApprove: {
      section: "Excepción",
      title: "Ejecutar todos los comandos sin preguntar",
      warningApp:
        "En todos los proyectos, Mokun solo pregunta por comandos peligrosos como rm -rf. Un simple rm borra sin preguntar.",
      warningProject:
        "Mokun solo pregunta por comandos peligrosos como rm -rf. Un simple rm borra sin preguntar."
    },
    grants: {
      title: "Siempre permitido",
      cleanUp: "Limpiar…",
      cleanUpTitle: "Limpiar permisos",
      placeholder: "Comando, p. ej. npm test",
      allow: "Permitir",
      search: "Búsqueda",
      show: "Mostrar",
      empty: "Nada todavía. «Siempre» en una pregunta lo añade aquí.",
      nothingFound: "No se encontró nada",
      everywhere: "Permitido en todos los proyectos",
      shipped:
        "Los comandos de lectura como ls y grep se ejecutan dentro de un proyecto sin preguntar.",
      sandboxHint:
        "Mientras la sandbox está activa, la mayoría de los comandos se ejecutan también sin estar en la lista.",
      remove: "Quitar {{entry}}",
      removeCount: "Quitar {{amount}}",
      removed_one: "{{count}} permiso quitado",
      removed_many: "{{count}} de permisos quitados",
      removed_other: "{{count}} permisos quitados",
      undo: "Deshacer",
      loadFailed: "No se pudo cargar la lista: {{error}}",
      removeFailed: "No se pudo quitar el permiso: {{error}}",
      addFailed: "No se pudo añadir el comando: {{error}}",
      filter: {
        all: "Todos",
        commands: "Comandos",
        folders: "Carpetas",
        access: "Accesos",
        connectors: "Conectores",
        websites: "Sitios web"
      },
      detail: {
        read: "Leer",
        readWrite: "Leer y escribir",
        internet: "Internet",
        credential: "Archivo de credenciales",
        viewOnly: "Solo ver",
        viewOperate: "Ver y usar",
        generalChats: "Solo en chats generales",
        outsideProjects: "También fuera de los proyectos"
      },
      cleanup: {
        unusable: "nunca se aplica",
        coveredBy: "incluido en «{{entry}}»",
        covered: "incluido en otros permisos"
      }
    },
    rules: {
      section: "Reglas",
      title: "Reglas de permisos",
      defaultMode: "Modo predeterminado",
      ignored: "Sin efecto: solo la app puede permitir",
      order: "Denegar prevalece sobre preguntar, y preguntar sobre permitir.",
      placeholder: "Regla, p. ej. Bash(git push:*) o Read(./secrets/**)",
      kind: "Tipo",
      editedInFile: "Se edita en su propio archivo",
      readOnly: "Regla de solo lectura",
      loadFailed: "No se pudieron cargar las reglas de permisos: {{error}}"
    },
    hooks: {
      title: "Hooks",
      project: "Proyecto",
      runAll: "Ejecutar hooks en este proyecto",
      runAllDetail:
        "Comandos que se ejecutan solos mientras el agente trabaja, como una comprobación antes de cada comando de shell.",
      managed: "De tu organización",
      user: "Tuyos, en todos los proyectos",
      setup: "De una configuración importada",
      skills: "Skills",
      allow: "Permitir hooks",
      untrusted: "No se ejecutan hasta que los permitas.",
      changed: "Han cambiado desde que los permitiste, por eso no se ejecutan.",
      stopSkill: "Detener los hooks de este skill en este proyecto",
      skipped: "No compatibles, nunca se ejecutan: {{names}}",
      editJson: "Editar como JSON…",
      done: "Listo",
      moment: {
        SessionStart: "Al empezar un chat",
        UserPromptSubmit: "Con cada mensaje que envías",
        PreToolUse: "Antes de usar una herramienta",
        PostToolUse: "Después de usar una herramienta",
        PostToolUseFailure: "Después de que falle una herramienta",
        PostToolBatch: "Después de usar varias herramientas",
        Stop: "Al terminar una respuesta",
        PreCompact: "Antes de resumir un chat largo",
        Notification: "Cuando Mokun te necesita",
        SubagentStop: "Cuando termina un subagente",
        SessionEnd: "Al terminar un chat"
      }
    }
  },
  fr: {
    title: "Commandes shell",
    appSettings: "Paramètres de l’app",
    onlyHere: "Seulement dans ce projet",
    useAppSetting: "Utiliser le paramètre de l’app",
    chatNote: "Dans les projets de chat, le paramètre de l’app s’applique toujours.",
    loadFailed: "Impossible de charger les paramètres : {{error}}",
    saveFailed: "Échec de l’enregistrement : {{error}}",
    sandbox: {
      title: "Bac à sable",
      prefer: "Si disponible",
      require: "Toujours",
      off: "Désactivé",
      enforced: "Toujours actif dans cette app",
      active: "Actif sur {{device}}"
    },
    status: {
      fullAccess: "Les commandes ont un accès complet.",
      fullAccessAsks:
        "Les commandes ont un accès complet. Mokun demande avant les nouvelles commandes.",
      unavailableRefuses: "Non disponible ici. Mokun n’exécute aucune commande.",
      unavailableFullAccess: "Non disponible ici. Les commandes ont un accès complet.",
      unavailableAsks: "Non disponible ici. Mokun demande avant les nouvelles commandes."
    },
    internet: {
      title: "Accès à Internet",
      infoMacos:
        "Désactivé : les registres de paquets comme npm, pip et cargo restent accessibles, tout comme les services de cet ordinateur. Rien d’autre.",
      infoLinux:
        "Désactivé : les registres de paquets comme npm, pip et cargo restent accessibles. Rien d’autre, pas même les services de cet ordinateur.",
      infoWindows:
        "Désactivé : rien n’est accessible sur Internet, pas même les registres de paquets comme npm, pip et cargo."
    },
    localServers: {
      title: "Serveurs locaux",
      info: "Les commandes peuvent démarrer un serveur de développement. S’il écoute sur toutes les interfaces, il est accessible depuis votre réseau."
    },
    docker: {
      title: "Docker",
      infoMacos:
        "Donne aux commandes un accès complet au service Docker. Désactivé : Mokun demande avant chaque commande Docker.",
      infoLinux:
        "Donne aux commandes l’accès à un service Docker sans root de votre session. Un service système est accessible avec ou sans ce paramètre."
    },
    files: {
      title: "Fichiers du projet",
      canChange: "Modifiables",
      readOnly: "Lecture seule"
    },
    npm: {
      title: "Bloquer les scripts d’installation npm",
      info: "Les paquets peuvent exécuter leur propre code pendant l’installation. Avec ce paramètre, ils ne le font pas."
    },
    overrides: {
      title: "Projets avec leur propre paramètre",
      sandboxOff: "Bac à sable désactivé",
      sandboxPrefer: "Bac à sable si disponible",
      sandboxRequire: "Bac à sable toujours",
      internetOn: "Accès à Internet activé",
      internetOff: "Accès à Internet désactivé",
      serversOn: "Serveurs locaux activés",
      serversOff: "Serveurs locaux désactivés",
      runsAll: "Exécute toute commande sans demander",
      asks: "Demande avant les nouvelles commandes"
    },
    autoApprove: {
      section: "Exception",
      title: "Exécuter chaque commande sans demander",
      warningApp:
        "Dans tous les projets, Mokun ne demande que pour les commandes risquées comme rm -rf. Un simple rm supprime sans demander.",
      warningProject:
        "Mokun ne demande que pour les commandes risquées comme rm -rf. Un simple rm supprime sans demander."
    },
    grants: {
      title: "Toujours autorisé",
      cleanUp: "Nettoyer…",
      cleanUpTitle: "Nettoyer les autorisations",
      placeholder: "Commande, p. ex. npm test",
      allow: "Autoriser",
      search: "Recherche",
      show: "Afficher",
      empty: "Rien pour l’instant. « Toujours » dans une demande l’ajoute ici.",
      nothingFound: "Aucun résultat",
      everywhere: "Autorisé dans tous les projets",
      shipped:
        "Les commandes de lecture comme ls et grep s’exécutent dans un projet sans demander.",
      sandboxHint:
        "Tant que le bac à sable est actif, la plupart des commandes s’exécutent même sans figurer dans la liste.",
      remove: "Retirer {{entry}}",
      removeCount: "Retirer {{amount}}",
      removed_one: "{{count}} autorisation retirée",
      removed_many: "{{count}} d’autorisations retirées",
      removed_other: "{{count}} autorisations retirées",
      undo: "Annuler",
      loadFailed: "Impossible de charger la liste : {{error}}",
      removeFailed: "Impossible de retirer l’autorisation : {{error}}",
      addFailed: "Impossible d’ajouter la commande : {{error}}",
      filter: {
        all: "Tous",
        commands: "Commandes",
        folders: "Dossiers",
        access: "Accès",
        connectors: "Connecteurs",
        websites: "Sites web"
      },
      detail: {
        read: "Lire",
        readWrite: "Lire et écrire",
        internet: "Internet",
        credential: "Fichier d’identifiants",
        viewOnly: "Voir seulement",
        viewOperate: "Voir et utiliser",
        generalChats: "Seulement dans les chats généraux",
        outsideProjects: "Aussi hors des projets"
      },
      cleanup: {
        unusable: "ne s’applique jamais",
        coveredBy: "inclus dans « {{entry}} »",
        covered: "inclus dans d’autres autorisations"
      }
    },
    rules: {
      section: "Règles",
      title: "Règles d’autorisation",
      defaultMode: "Mode par défaut",
      ignored: "Sans effet : seule l’app peut autoriser",
      order: "Refuser l’emporte sur confirmer, confirmer sur autoriser.",
      placeholder: "Règle, p. ex. Bash(git push:*) ou Read(./secrets/**)",
      kind: "Type",
      editedInFile: "Se modifie dans son propre fichier",
      readOnly: "Règle en lecture seule",
      loadFailed: "Impossible de charger les règles d’autorisation : {{error}}"
    },
    hooks: {
      title: "Hooks",
      project: "Projet",
      runAll: "Exécuter les hooks dans ce projet",
      runAllDetail:
        "Des commandes qui s’exécutent seules pendant que l’agent travaille, comme une vérification avant chaque commande shell.",
      managed: "De votre organisation",
      user: "Les vôtres, dans tous les projets",
      setup: "D’une configuration importée",
      skills: "Skills",
      allow: "Autoriser les hooks",
      untrusted: "Ils ne s’exécutent pas sans votre autorisation.",
      changed: "Modifiés depuis votre autorisation, ils ne s’exécutent donc pas.",
      stopSkill: "Arrêter les hooks de ce skill dans ce projet",
      skipped: "Non pris en charge, jamais exécutés : {{names}}",
      editJson: "Modifier en JSON…",
      done: "Terminé",
      moment: {
        SessionStart: "Au début d’un chat",
        UserPromptSubmit: "À chaque message que vous envoyez",
        PreToolUse: "Avant l’exécution d’un outil",
        PostToolUse: "Après l’exécution d’un outil",
        PostToolUseFailure: "Après l’échec d’un outil",
        PostToolBatch: "Après l’exécution de plusieurs outils",
        Stop: "Quand une réponse est terminée",
        PreCompact: "Avant le résumé d’une longue discussion",
        Notification: "Quand Mokun a besoin de vous",
        SubagentStop: "Quand un sous-agent a terminé",
        SessionEnd: "Quand une discussion se termine"
      }
    }
  },
  "zh-Hans": {
    title: "Shell 命令",
    appSettings: "应用设置",
    onlyHere: "仅此项目",
    useAppSetting: "使用应用设置",
    chatNote: "聊天项目始终使用应用设置。",
    loadFailed: "无法加载设置：{{error}}",
    saveFailed: "保存失败：{{error}}",
    sandbox: {
      title: "沙盒",
      prefer: "可用时",
      require: "始终",
      off: "关",
      enforced: "在此应用中始终启用",
      active: "在{{device}}上已启用"
    },
    status: {
      fullAccess: "命令拥有完全访问权限。",
      fullAccessAsks: "命令拥有完全访问权限。运行新命令前 Mokun 会询问。",
      unavailableRefuses: "此处不可用。Mokun 不会运行任何命令。",
      unavailableFullAccess: "此处不可用。命令拥有完全访问权限。",
      unavailableAsks: "此处不可用。运行新命令前 Mokun 会询问。"
    },
    internet: {
      title: "互联网访问",
      infoMacos: "关闭时，npm、pip、cargo 等软件包源和这台电脑上的服务仍可访问，其他一律不可访问。",
      infoLinux:
        "关闭时，npm、pip、cargo 等软件包源仍可访问，其他一律不可访问，包括这台电脑上的服务。",
      infoWindows: "关闭时，无法访问互联网上的任何内容，包括 npm、pip、cargo 等软件包源。"
    },
    localServers: {
      title: "本地服务器",
      info: "命令可以启动开发服务器。监听所有网络接口的服务器可从你的网络访问。"
    },
    docker: {
      title: "Docker",
      infoMacos: "让命令完全访问 Docker 服务。关闭时，Mokun 会在每个 Docker 命令前询问。",
      infoLinux:
        "让命令访问你会话中的无 root Docker 服务。系统级 Docker 服务无论是否开启此开关都可访问。"
    },
    files: {
      title: "项目文件",
      canChange: "可修改",
      readOnly: "只读"
    },
    npm: {
      title: "阻止 npm 安装脚本",
      info: "软件包在安装时可能会运行自己的代码。开启后则不会运行。"
    },
    overrides: {
      title: "有单独设置的项目",
      sandboxOff: "沙盒已关闭",
      sandboxPrefer: "可用时使用沙盒",
      sandboxRequire: "始终使用沙盒",
      internetOn: "互联网访问已开启",
      internetOff: "互联网访问已关闭",
      serversOn: "本地服务器已开启",
      serversOff: "本地服务器已关闭",
      runsAll: "运行任何命令都不询问",
      asks: "运行新命令前询问"
    },
    autoApprove: {
      section: "例外",
      title: "运行所有命令且不询问",
      warningApp:
        "在所有项目中，Mokun 只会询问 rm -rf 之类的高风险命令。普通的 rm 会直接删除，不再询问。",
      warningProject: "Mokun 只会询问 rm -rf 之类的高风险命令。普通的 rm 会直接删除，不再询问。"
    },
    grants: {
      title: "始终允许",
      cleanUp: "清理…",
      cleanUpTitle: "清理允许项",
      placeholder: "命令，例如 npm test",
      allow: "允许",
      search: "搜索",
      show: "显示",
      empty: "暂无内容。在询问中选择“始终”后会添加到这里。",
      nothingFound: "未找到",
      everywhere: "在所有项目中允许",
      shipped: "ls、grep 等读取命令在项目内运行时不会询问。",
      sandboxHint: "沙盒启用时，大多数命令不在列表中也能运行。",
      remove: "移除 {{entry}}",
      removeCount: "移除 {{amount}} 项",
      removed_other: "已移除 {{count}} 个允许项",
      undo: "撤销",
      loadFailed: "无法加载列表：{{error}}",
      removeFailed: "无法移除该允许项：{{error}}",
      addFailed: "无法添加命令：{{error}}",
      filter: {
        all: "全部",
        commands: "命令",
        folders: "文件夹",
        access: "访问",
        connectors: "连接器",
        websites: "网站"
      },
      detail: {
        read: "读取",
        readWrite: "读写",
        internet: "互联网",
        credential: "凭据文件",
        viewOnly: "仅查看",
        viewOperate: "查看和操作",
        generalChats: "仅在普通聊天中",
        outsideProjects: "在项目之外也有效"
      },
      cleanup: {
        unusable: "从不生效",
        coveredBy: "已包含在“{{entry}}”中",
        covered: "已包含在其他允许项中"
      }
    },
    rules: {
      section: "规则",
      title: "权限规则",
      defaultMode: "默认模式",
      ignored: "无效：只能在应用设置中允许",
      order: "拒绝优先于询问，询问优先于允许。",
      placeholder: "规则，例如 Bash(git push:*)、Read(./secrets/**)",
      kind: "类型",
      editedInFile: "在其所属文件中编辑",
      readOnly: "只读规则",
      loadFailed: "无法加载权限规则：{{error}}"
    },
    hooks: {
      title: "钩子",
      project: "项目",
      runAll: "在此项目中运行钩子",
      runAllDetail: "智能体工作时自动运行的命令，例如在每条 Shell 命令之前进行检查。",
      managed: "来自你的组织",
      user: "你的，适用于所有项目",
      setup: "来自导入的配置",
      skills: "技能",
      allow: "允许钩子",
      untrusted: "在你允许之前不会运行。",
      changed: "自你允许后已更改，因此不会运行。",
      stopSkill: "在此项目中停止此技能的钩子",
      skipped: "不受支持，不会运行：{{names}}",
      editJson: "以 JSON 编辑…",
      done: "完成",
      moment: {
        SessionStart: "聊天开始时",
        UserPromptSubmit: "每次发送消息时",
        PreToolUse: "工具运行前",
        PostToolUse: "工具运行后",
        PostToolUseFailure: "工具失败后",
        PostToolBatch: "多个工具运行后",
        Stop: "回答完成时",
        PreCompact: "长对话被总结之前",
        Notification: "当 Mokun 需要你时",
        SubagentStop: "当子智能体完成时",
        SessionEnd: "当对话结束时"
      }
    }
  },
  ja: {
    title: "シェルコマンド",
    appSettings: "アプリの設定",
    onlyHere: "このプロジェクトのみ",
    useAppSetting: "アプリの設定を使う",
    chatNote: "チャットのプロジェクトでは常にアプリの設定が適用されます。",
    loadFailed: "設定を読み込めませんでした：{{error}}",
    saveFailed: "保存に失敗しました：{{error}}",
    sandbox: {
      title: "サンドボックス",
      prefer: "利用可能な場合",
      require: "常に",
      off: "オフ",
      enforced: "このアプリでは常にオン",
      active: "{{device}}で有効"
    },
    status: {
      fullAccess: "コマンドはすべてにアクセスできます。",
      fullAccessAsks:
        "コマンドはすべてにアクセスできます。新しいコマンドの前に Mokun が確認します。",
      unavailableRefuses: "ここでは利用できません。Mokun はコマンドを実行しません。",
      unavailableFullAccess: "ここでは利用できません。コマンドはすべてにアクセスできます。",
      unavailableAsks: "ここでは利用できません。新しいコマンドの前に Mokun が確認します。"
    },
    internet: {
      title: "インターネットアクセス",
      infoMacos:
        "オフの場合も、npm、pip、cargo などのパッケージレジストリとこのコンピュータ上のサービスには接続できます。それ以外には接続できません。",
      infoLinux:
        "オフの場合も、npm、pip、cargo などのパッケージレジストリには接続できます。このコンピュータ上のサービスを含め、それ以外には接続できません。",
      infoWindows:
        "オフの場合、npm、pip、cargo などのパッケージレジストリを含め、インターネットには一切接続できません。"
    },
    localServers: {
      title: "ローカルサーバ",
      info: "コマンドは開発サーバを起動できます。すべてのインターフェイスで待ち受けるサーバには、同じネットワークから接続できます。"
    },
    docker: {
      title: "Docker",
      infoMacos:
        "コマンドが Docker サービスにフルアクセスできます。オフの場合、Docker コマンドのたびに Mokun が確認します。",
      infoLinux:
        "セッション内の root 権限なしの Docker サービスにコマンドがアクセスできます。システム全体の Docker サービスには、この設定に関係なくアクセスできます。"
    },
    files: {
      title: "プロジェクトのファイル",
      canChange: "変更可能",
      readOnly: "読み取り専用"
    },
    npm: {
      title: "npm のインストールスクリプトをブロック",
      info: "パッケージはインストール中に独自のコードを実行できます。オンにすると実行されません。"
    },
    overrides: {
      title: "独自の設定があるプロジェクト",
      sandboxOff: "サンドボックスはオフ",
      sandboxPrefer: "利用できるときはサンドボックスを使用",
      sandboxRequire: "サンドボックスは常にオン",
      internetOn: "インターネットアクセスはオン",
      internetOff: "インターネットアクセスはオフ",
      serversOn: "ローカルサーバはオン",
      serversOff: "ローカルサーバはオフ",
      runsAll: "すべてのコマンドを確認なしで実行",
      asks: "新しいコマンドの前に確認"
    },
    autoApprove: {
      section: "例外",
      title: "すべてのコマンドを確認なしで実行",
      warningApp:
        "すべてのプロジェクトで、Mokun が確認するのは rm -rf のような危険なコマンドだけです。通常の rm は確認なしで削除します。",
      warningProject:
        "Mokun が確認するのは rm -rf のような危険なコマンドだけです。通常の rm は確認なしで削除します。"
    },
    grants: {
      title: "常に許可",
      cleanUp: "整理…",
      cleanUpTitle: "許可を整理",
      placeholder: "コマンド（例：npm test）",
      allow: "許可",
      search: "検索",
      show: "表示",
      empty: "まだありません。確認で「常に」を選ぶとここに追加されます。",
      nothingFound: "該当する項目はありません",
      everywhere: "すべてのプロジェクトで許可",
      shipped: "ls や grep などの読み取りコマンドは、プロジェクト内では確認なしで実行されます。",
      sandboxHint: "サンドボックスが有効な間は、ほとんどのコマンドがリストになくても実行されます。",
      remove: "{{entry}} を削除",
      removeCount: "{{amount}} 件を削除",
      removed_other: "{{count}} 件の許可を削除しました",
      undo: "元に戻す",
      loadFailed: "リストを読み込めませんでした：{{error}}",
      removeFailed: "許可を削除できませんでした：{{error}}",
      addFailed: "コマンドを追加できませんでした：{{error}}",
      filter: {
        all: "すべて",
        commands: "コマンド",
        folders: "フォルダ",
        access: "アクセス",
        connectors: "コネクタ",
        websites: "Web サイト"
      },
      detail: {
        read: "読み取り",
        readWrite: "読み書き",
        internet: "インターネット",
        credential: "認証情報ファイル",
        viewOnly: "表示のみ",
        viewOperate: "表示と操作",
        generalChats: "一般のチャットのみ",
        outsideProjects: "プロジェクト外でも有効"
      },
      cleanup: {
        unusable: "適用されることがありません",
        coveredBy: "「{{entry}}」に含まれています",
        covered: "ほかの許可に含まれています"
      }
    },
    rules: {
      section: "ルール",
      title: "権限ルール",
      defaultMode: "デフォルトモード",
      ignored: "無効：許可できるのはアプリの設定だけです",
      order: "拒否は確認より、確認は許可より優先されます。",
      placeholder: "ルール（例：Bash(git push:*)、Read(./secrets/**)）",
      kind: "種類",
      editedInFile: "元のファイルで編集します",
      readOnly: "読み取り専用のルール",
      loadFailed: "権限ルールを読み込めませんでした：{{error}}"
    },
    hooks: {
      title: "フック",
      project: "プロジェクト",
      runAll: "このプロジェクトでフックを実行",
      runAllDetail:
        "エージェントの作業中に自動で実行されるコマンドです。例：シェルコマンドの前に毎回行うチェック。",
      managed: "組織のフック",
      user: "自分のフック（すべてのプロジェクト）",
      setup: "読み込んだセットアップのフック",
      skills: "スキル",
      allow: "フックを許可",
      untrusted: "許可するまで実行されません。",
      changed: "許可した後に変更されたため、実行されません。",
      stopSkill: "このプロジェクトでこのスキルのフックを停止",
      skipped: "未対応のため実行されません：{{names}}",
      editJson: "JSON で編集…",
      done: "完了",
      moment: {
        SessionStart: "チャットの開始時",
        UserPromptSubmit: "メッセージを送信するたび",
        PreToolUse: "ツールの実行前",
        PostToolUse: "ツールの実行後",
        PostToolUseFailure: "ツールが失敗した後",
        PostToolBatch: "複数のツールの実行後",
        Stop: "回答の完了時",
        PreCompact: "長いチャットを要約する前",
        Notification: "Mokun が対応を待っているとき",
        SubagentStop: "サブエージェントが完了したとき",
        SessionEnd: "チャットが終了したとき"
      }
    }
  }
};
