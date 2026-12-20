import type { SectionCatalogs } from "../section.js";

const en = {
  page: {
    title: "Skills",
    description:
      "Ready-made know-how Mokun picks up for a task. Available in every chat; a project can add its own or turn them off."
  },
  panel: {
    label: "Skills panel",
    installed: "Installed",
    installedHelp: "Skills installed on {{device}} or project",
    browse: "Browse",
    browseHelp: "Browse the skills.sh skill registry",
    plugins: "Plugins",
    pluginsHelp: "Install Claude Code plugins from GitHub"
  },
  list: {
    refresh: "Refresh",
    filter: "Filter skills",
    searchPlaceholder: "Search skills",
    clearSearch: "Clear search",
    empty: "No skills found — add a skill above, or find one under Browse.",
    noMatches: "No matching skills",
    label: "Skills",
    installFailed: "Installation failed."
  },
  errors: {
    load: "Could not load skills",
    export: "Could not export {{name}}",
    delete: "Could not delete {{name}}",
    update: "Could not update {{name}}"
  },
  project: {
    title: "In this project",
    enable: "Turn {{name}} on or off in this project"
  },
  card: {
    noDescription: "No description provided yet.",
    export: "Export skill {{name}}",
    exportTitle: "Export as .skill package",
    delete: "Delete skill {{name}}",
    deleteTitle: "Delete skill",
    open: "Open skill {{name}}"
  },
  import: {
    scopeGlobal: "All chats",
    scopeProject: "This project",
    hintGlobal: "Installed for all chats.",
    hintProject: "Installed only in the current project folder.",
    formatsTitle: "Formats",
    formatsBody:
      "A Claude-style .skill or .zip package, a skill folder, or a single SKILL.md file.",
    foundTitle: "Found automatically",
    foundBody:
      "Mokun also picks up skills from .mokun/skills and .claude/skills in the project, and from ~/.claude/skills, ~/.cursor/skills, ~/.agents and ~/.config/mokun/skills.",
    sourcesInfo: "Where skills come from",
    title: "Add a skill",
    installing: "Installing",
    installingTitle: "Installing skill…",
    hint: "Drop a skill file or folder here, or choose one.",
    scope: "Install scope",
    choose: "Choose skill package file",
    chooseButton: "Choose…"
  },
  plugins: {
    urlLabel: "GitHub URL of a Claude Code plugin",
    preview: "Preview",
    previewFailed: "Preview failed",
    installFailed: "Install failed",
    uninstallFailed: "Uninstall failed",
    pluginLabel: "Plugin {{name}}",
    components: "Components",
    cancel: "Cancel",
    alreadyInstalled: "Already installed",
    install: "Install plugin",
    emptyTitle: "No plugins installed by Mokun",
    emptyText:
      "Paste a GitHub link to a Claude Code plugin above. Plugins you installed in Claude Code load on their own.",
    installedLabel: "Installed plugins",
    shadowed: "Claude Code’s copy of this plugin is used instead",
    uninstall: "Uninstall"
  },
  files: {
    truncated: "truncated",
    markdownView: "Markdown view",
    preview: "Preview",
    source: "Source",
    binaryTitle: "Binary file",
    binaryMessage: "{{path}} is {{size}} and can’t be previewed as text.",
    bytes_one: "{{count}} byte",
    bytes_other: "{{count}} bytes"
  },
  source: {
    project: "This project",
    builtin: "Built-in",
    remote: "Remote",
    global: "Personal · all chats",
    personal: "Personal"
  },
  trigger: {
    slashAndAuto: "Slash command + auto",
    auto: "Auto-detected"
  },
  detail: {
    label: "Skill {{name}}",
    backTitle: "Back to all skills",
    back: "Skills",
    exporting: "Exporting…",
    export: "Export .skill",
    deleteTitle: "Delete this skill",
    dismissError: "Dismiss error",
    files: "Files",
    loading: "Loading…",
    tree: "Skill files",
    selectTitle: "Select a file",
    selectText: "Choose a file from the tree to view its contents.",
    confirmTitle: "Delete “{{name}}”?",
    confirmMessage: "This permanently removes the skill folder from disk. This cannot be undone.",
    cancel: "Cancel",
    deleteSkill: "Delete skill",
    exportFailed: "Export failed.",
    deleteFailed: "The skill could not be deleted.",
    fileGone: "The selected file is no longer available.",
    readFailed: "Could not read file",
    listFailed: "Could not list skill files"
  },
  registry: {
    title: "skills.sh skill registry",
    count_one: "{{count}} skill",
    count_other: "{{count}} skills",
    installs_one: "{{count}} install",
    installs_other: "{{count}} installs",
    intro:
      "Discover community skills from skills.sh. An installed skill is available at once, so review it first.",
    search: "Search registry",
    clearSearch: "Clear registry search",
    loading: "Loading",
    unavailable: "Registry unavailable — {{error}}",
    empty: "No skills found — try a different search term.",
    previous: "Previous",
    next: "Next",
    page: "Page {{current}} of {{total}}",
    cardLabel: "Skill {{name}}"
  },
  sheet: {
    securityWarnings: "Installed with security warnings — review scripts before enabling.",
    scopeGlobal: "All chats",
    scopeProject: "This project",
    installTo: "Install to",
    scopeToggle: "Install scope {{scope}} — click to switch",
    openSkillsSh: "Open on skills.sh",
    installLabel: "Install skill",
    install: "Install",
    backLabel: "Back to skill detail",
    back: "Back",
    confirmLabel: "Confirm install skill",
    installing: "Installing…",
    installSkill: "Install skill",
    dialogLabel: "Install skill {{name}}",
    noSource: "This skill has no public source repository and cannot be installed automatically.",
    audits: "Security audits",
    auditPass: "Passed",
    auditWarn: "Warning",
    auditFail: "Failed",
    reviewTitle: "Review before you enable",
    reviewBody:
      "Skills can instruct the agent to run shell commands, read files, and call external tools. Only install skills from authors you trust.",
    readFirst: "Always read SKILL.md and any scripts/ before enabling.",
    scanNote:
      "Mokun scans for obvious red flags, but cannot guarantee safety. An installed skill is available to the model at once.",
    acknowledge: "I understand and will review the skill contents"
  }
} as const;

export const skills: SectionCatalogs<typeof en> = {
  en,
  de: {
    page: {
      title: "Skills",
      description:
        "Fertiges Know-how, das Mokun für eine Aufgabe aufgreift. In jedem Chat verfügbar; ein Projekt kann eigene ergänzen oder sie abschalten."
    },
    panel: {
      label: "Skill-Bereich",
      installed: "Installiert",
      installedHelp: "Auf {{device}} oder in diesem Projekt installierte Skills",
      browse: "Entdecken",
      browseHelp: "skills.sh-Skill-Verzeichnis durchsuchen",
      plugins: "Plugins",
      pluginsHelp: "Claude-Code-Plugins von GitHub installieren"
    },
    list: {
      refresh: "Aktualisieren",
      filter: "Skills filtern",
      searchPlaceholder: "Skills suchen",
      clearSearch: "Suche löschen",
      empty:
        "Keine Skills gefunden – füge oben einen Skill hinzu oder finde einen unter „Entdecken“.",
      noMatches: "Keine passenden Skills",
      label: "Skills",
      installFailed: "Installation fehlgeschlagen."
    },
    errors: {
      load: "Skills konnten nicht geladen werden",
      export: "{{name}} konnte nicht exportiert werden",
      delete: "{{name}} konnte nicht gelöscht werden",
      update: "{{name}} konnte nicht geändert werden"
    },
    project: {
      title: "In diesem Projekt",
      enable: "{{name}} in diesem Projekt ein- oder ausschalten"
    },
    card: {
      noDescription: "Noch keine Beschreibung vorhanden.",
      export: "Skill {{name}} exportieren",
      exportTitle: "Als .skill-Paket exportieren",
      delete: "Skill {{name}} löschen",
      deleteTitle: "Skill löschen",
      open: "Skill {{name}} öffnen"
    },
    import: {
      scopeGlobal: "Alle Chats",
      scopeProject: "Dieses Projekt",
      hintGlobal: "Für alle Chats installiert.",
      hintProject: "Nur im aktuellen Projektordner installiert.",
      formatsTitle: "Formate",
      formatsBody:
        "Ein .skill- oder .zip-Paket im Claude-Stil, ein Skill-Ordner oder eine einzelne SKILL.md-Datei.",
      foundTitle: "Automatisch gefunden",
      foundBody:
        "Mokun übernimmt außerdem Skills aus .mokun/skills und .claude/skills im Projekt sowie aus ~/.claude/skills, ~/.cursor/skills, ~/.agents und ~/.config/mokun/skills.",
      sourcesInfo: "Woher Skills kommen",
      title: "Skill hinzufügen",
      installing: "Wird installiert",
      installingTitle: "Skill wird installiert…",
      hint: "Ziehe eine Skill-Datei oder einen Ordner hierher oder wähle einen aus.",
      scope: "Installationsbereich",
      choose: "Skill-Paketdatei auswählen",
      chooseButton: "Auswählen…"
    },
    plugins: {
      urlLabel: "GitHub-URL eines Claude-Code-Plugins",
      preview: "Vorschau",
      previewFailed: "Vorschau fehlgeschlagen",
      installFailed: "Installation fehlgeschlagen",
      uninstallFailed: "Deinstallation fehlgeschlagen",
      pluginLabel: "Plugin {{name}}",
      components: "Komponenten",
      cancel: "Abbrechen",
      alreadyInstalled: "Bereits installiert",
      install: "Plugin installieren",
      emptyTitle: "Keine von Mokun installierten Plugins",
      emptyText:
        "Füge oben einen GitHub-Link zu einem Claude-Code-Plugin ein. In Claude Code installierte Plugins werden automatisch geladen.",
      installedLabel: "Installierte Plugins",
      shadowed: "Stattdessen wird die Kopie dieses Plugins aus Claude Code verwendet",
      uninstall: "Deinstallieren"
    },
    files: {
      truncated: "gekürzt",
      markdownView: "Markdown-Ansicht",
      preview: "Vorschau",
      source: "Quelltext",
      binaryTitle: "Binärdatei",
      binaryMessage: "{{path}} ist {{size}} groß und kann nicht als Text angezeigt werden.",
      bytes_one: "{{count}} Byte",
      bytes_other: "{{count}} Byte"
    },
    source: {
      project: "Dieses Projekt",
      builtin: "Integriert",
      remote: "Remote",
      global: "Persönlich · alle Chats",
      personal: "Persönlich"
    },
    trigger: {
      slashAndAuto: "Slash-Befehl + automatisch",
      auto: "Automatisch erkannt"
    },
    detail: {
      label: "Skill {{name}}",
      backTitle: "Zurück zu allen Skills",
      back: "Skills",
      exporting: "Wird exportiert…",
      export: "Als .skill exportieren",
      deleteTitle: "Diesen Skill löschen",
      dismissError: "Fehler ausblenden",
      files: "Dateien",
      loading: "Wird geladen…",
      tree: "Skill-Dateien",
      selectTitle: "Datei auswählen",
      selectText: "Wähle im Baum eine Datei aus, um ihren Inhalt anzuzeigen.",
      confirmTitle: "„{{name}}“ löschen?",
      confirmMessage:
        "Der Skill-Ordner wird dauerhaft von der Festplatte entfernt. Das lässt sich nicht rückgängig machen.",
      cancel: "Abbrechen",
      deleteSkill: "Skill löschen",
      exportFailed: "Export fehlgeschlagen.",
      deleteFailed: "Der Skill konnte nicht gelöscht werden.",
      fileGone: "Die ausgewählte Datei ist nicht mehr verfügbar.",
      readFailed: "Datei konnte nicht gelesen werden",
      listFailed: "Skill-Dateien konnten nicht aufgelistet werden"
    },
    registry: {
      title: "skills.sh-Skill-Verzeichnis",
      count_one: "{{count}} Skill",
      count_other: "{{count}} Skills",
      installs_one: "{{count}} Installation",
      installs_other: "{{count}} Installationen",
      intro:
        "Entdecke Community-Skills von skills.sh. Ein installierter Skill steht sofort bereit, prüfe ihn also vorher.",
      search: "Verzeichnis durchsuchen",
      clearSearch: "Verzeichnissuche löschen",
      loading: "Wird geladen",
      unavailable: "Verzeichnis nicht verfügbar – {{error}}",
      empty: "Keine Skills gefunden – versuche einen anderen Suchbegriff.",
      previous: "Zurück",
      next: "Weiter",
      page: "Seite {{current}} von {{total}}",
      cardLabel: "Skill {{name}}"
    },
    sheet: {
      securityWarnings:
        "Mit Sicherheitswarnungen installiert – prüfe die Skripte, bevor du den Skill aktivierst.",
      scopeGlobal: "Alle Chats",
      scopeProject: "Dieses Projekt",
      installTo: "Installieren in",
      scopeToggle: "Installationsbereich {{scope}} – zum Wechseln klicken",
      openSkillsSh: "Auf skills.sh öffnen",
      installLabel: "Skill installieren",
      install: "Installieren",
      backLabel: "Zurück zu den Skill-Details",
      back: "Zurück",
      confirmLabel: "Installation des Skills bestätigen",
      installing: "Wird installiert…",
      installSkill: "Skill installieren",
      dialogLabel: "Skill {{name}} installieren",
      noSource:
        "Dieser Skill hat kein öffentliches Quell-Repository und kann nicht automatisch installiert werden.",
      audits: "Sicherheitsprüfungen",
      auditPass: "Bestanden",
      auditWarn: "Warnung",
      auditFail: "Fehlgeschlagen",
      reviewTitle: "Vor dem Aktivieren prüfen",
      reviewBody:
        "Skills können den Agenten anweisen, Shell-Befehle auszuführen, Dateien zu lesen und externe Tools aufzurufen. Installiere nur Skills von Autoren, denen du vertraust.",
      readFirst: "Lies vor dem Aktivieren immer SKILL.md und alle Dateien unter scripts/.",
      scanNote:
        "Mokun sucht nach offensichtlichen Warnsignalen, kann aber keine Sicherheit garantieren. Ein installierter Skill steht dem Modell sofort zur Verfügung.",
      acknowledge: "Ich habe das verstanden und prüfe den Inhalt des Skills"
    }
  },
  es: {
    page: {
      title: "Skills",
      description:
        "Conocimiento ya preparado que Mokun usa para una tarea. Disponible en todos los chats; un proyecto puede añadir los suyos o desactivarlos."
    },
    panel: {
      label: "Panel de skills",
      installed: "Instalados",
      installedHelp: "Skills instalados en {{device}} o proyecto",
      browse: "Explorar",
      browseHelp: "Explorar el registro de skills de skills.sh",
      plugins: "Plugins",
      pluginsHelp: "Instalar plugins de Claude Code desde GitHub"
    },
    list: {
      refresh: "Actualizar",
      filter: "Filtrar skills",
      searchPlaceholder: "Buscar skills",
      clearSearch: "Borrar búsqueda",
      empty: "No se encontraron skills: añade uno arriba o busca uno en Explorar.",
      noMatches: "Ningún skill coincide",
      label: "Skills",
      installFailed: "Error en la instalación."
    },
    errors: {
      load: "No se pudieron cargar los skills",
      export: "No se pudo exportar {{name}}",
      delete: "No se pudo eliminar {{name}}",
      update: "No se pudo cambiar {{name}}"
    },
    project: {
      title: "En este proyecto",
      enable: "Activar o desactivar {{name}} en este proyecto"
    },
    card: {
      noDescription: "Aún no hay descripción.",
      export: "Exportar skill {{name}}",
      exportTitle: "Exportar como paquete .skill",
      delete: "Eliminar skill {{name}}",
      deleteTitle: "Eliminar skill",
      open: "Abrir skill {{name}}"
    },
    import: {
      scopeGlobal: "Todos los chats",
      scopeProject: "Este proyecto",
      hintGlobal: "Se instala para todos los chats.",
      hintProject: "Se instala solo en la carpeta del proyecto actual.",
      formatsTitle: "Formatos",
      formatsBody:
        "Un paquete .skill o .zip al estilo de Claude, una carpeta de skill o un único archivo SKILL.md.",
      foundTitle: "Encontrado automáticamente",
      foundBody:
        "Mokun también detecta skills en .mokun/skills y .claude/skills dentro del proyecto, y en ~/.claude/skills, ~/.cursor/skills, ~/.agents y ~/.config/mokun/skills.",
      sourcesInfo: "De dónde vienen los skills",
      title: "Añadir un skill",
      installing: "Instalando",
      installingTitle: "Instalando skill…",
      hint: "Suelta aquí un archivo o carpeta de skill, o elige uno.",
      scope: "Ámbito de instalación",
      choose: "Elegir archivo de paquete de skill",
      chooseButton: "Elegir…"
    },
    plugins: {
      urlLabel: "URL de GitHub de un plugin de Claude Code",
      preview: "Vista previa",
      previewFailed: "Error en la vista previa",
      installFailed: "Error al instalar",
      uninstallFailed: "Error al desinstalar",
      pluginLabel: "Plugin {{name}}",
      components: "Componentes",
      cancel: "Cancelar",
      alreadyInstalled: "Ya instalado",
      install: "Instalar plugin",
      emptyTitle: "Mokun no ha instalado ningún plugin",
      emptyText:
        "Pega arriba un enlace de GitHub a un plugin de Claude Code. Los plugins instalados en Claude Code se cargan solos.",
      installedLabel: "Plugins instalados",
      shadowed: "Se usa la copia de este plugin de Claude Code",
      uninstall: "Desinstalar"
    },
    files: {
      truncated: "truncado",
      markdownView: "Vista de Markdown",
      preview: "Vista previa",
      source: "Código",
      binaryTitle: "Archivo binario",
      binaryMessage: "{{path}} ocupa {{size}} y no se puede previsualizar como texto.",
      bytes_one: "{{count}} byte",
      bytes_many: "{{count}} de bytes",
      bytes_other: "{{count}} bytes"
    },
    source: {
      project: "Este proyecto",
      builtin: "Integrado",
      remote: "Remoto",
      global: "Personal · todos los chats",
      personal: "Personal"
    },
    trigger: {
      slashAndAuto: "Comando con barra + automático",
      auto: "Detección automática"
    },
    detail: {
      label: "Skill {{name}}",
      backTitle: "Volver a todos los skills",
      back: "Skills",
      exporting: "Exportando…",
      export: "Exportar .skill",
      deleteTitle: "Eliminar este skill",
      dismissError: "Descartar error",
      files: "Archivos",
      loading: "Cargando…",
      tree: "Archivos del skill",
      selectTitle: "Selecciona un archivo",
      selectText: "Elige un archivo del árbol para ver su contenido.",
      confirmTitle: "¿Eliminar «{{name}}»?",
      confirmMessage:
        "Esto elimina de forma permanente la carpeta del skill del disco. No se puede deshacer.",
      cancel: "Cancelar",
      deleteSkill: "Eliminar skill",
      exportFailed: "Error al exportar.",
      deleteFailed: "No se pudo eliminar el skill.",
      fileGone: "El archivo seleccionado ya no está disponible.",
      readFailed: "No se pudo leer el archivo",
      listFailed: "No se pudieron listar los archivos del skill"
    },
    registry: {
      title: "Registro de skills de skills.sh",
      count_one: "{{count}} skill",
      count_many: "{{count}} de skills",
      count_other: "{{count}} skills",
      installs_one: "{{count}} instalación",
      installs_many: "{{count}} de instalaciones",
      installs_other: "{{count}} instalaciones",
      intro:
        "Descubre skills de la comunidad en skills.sh. Un skill instalado está disponible de inmediato, así que revísalo antes.",
      search: "Buscar en el registro",
      clearSearch: "Borrar búsqueda del registro",
      loading: "Cargando",
      unavailable: "Registro no disponible: {{error}}",
      empty: "No se encontraron skills: prueba con otro término de búsqueda.",
      previous: "Anterior",
      next: "Siguiente",
      page: "Página {{current}} de {{total}}",
      cardLabel: "Skill {{name}}"
    },
    sheet: {
      securityWarnings:
        "Instalado con advertencias de seguridad: revisa los scripts antes de activarlo.",
      scopeGlobal: "Todos los chats",
      scopeProject: "Este proyecto",
      installTo: "Instalar en",
      scopeToggle: "Ámbito de instalación {{scope}}: haz clic para cambiarlo",
      openSkillsSh: "Abrir en skills.sh",
      installLabel: "Instalar skill",
      install: "Instalar",
      backLabel: "Volver a los detalles del skill",
      back: "Atrás",
      confirmLabel: "Confirmar instalación del skill",
      installing: "Instalando…",
      installSkill: "Instalar skill",
      dialogLabel: "Instalar skill {{name}}",
      noSource:
        "Este skill no tiene un repositorio público de código fuente y no se puede instalar automáticamente.",
      audits: "Auditorías de seguridad",
      auditPass: "Superada",
      auditWarn: "Advertencia",
      auditFail: "Fallida",
      reviewTitle: "Revísalo antes de activarlo",
      reviewBody:
        "Los skills pueden indicar al agente que ejecute comandos de shell, lea archivos y llame a herramientas externas. Instala solo skills de autores en los que confíes.",
      readFirst: "Lee siempre SKILL.md y cualquier archivo de scripts/ antes de activarlo.",
      scanNote:
        "Mokun busca señales de alerta evidentes, pero no puede garantizar la seguridad. Un skill instalado está disponible para el modelo de inmediato.",
      acknowledge: "Lo entiendo y revisaré el contenido del skill"
    }
  },
  fr: {
    page: {
      title: "Skills",
      description:
        "Savoir-faire prêt à l’emploi que Mokun utilise pour une tâche. Disponible dans tous les chats ; un projet peut ajouter les siens ou les désactiver."
    },
    panel: {
      label: "Panneau des skills",
      installed: "Installés",
      installedHelp: "Skills installés sur {{device}} ou dans ce projet",
      browse: "Parcourir",
      browseHelp: "Parcourir le registre de skills skills.sh",
      plugins: "Plugins",
      pluginsHelp: "Installer des plugins Claude Code depuis GitHub"
    },
    list: {
      refresh: "Actualiser",
      filter: "Filtrer les skills",
      searchPlaceholder: "Rechercher des skills",
      clearSearch: "Effacer la recherche",
      empty: "Aucun skill trouvé : ajoutez-en un ci-dessus ou trouvez-en un dans Parcourir.",
      noMatches: "Aucun skill correspondant",
      label: "Skills",
      installFailed: "Échec de l’installation."
    },
    errors: {
      load: "Impossible de charger les skills",
      export: "Impossible d’exporter {{name}}",
      delete: "Impossible de supprimer {{name}}",
      update: "Impossible de modifier {{name}}"
    },
    project: {
      title: "Dans ce projet",
      enable: "Activer ou désactiver {{name}} dans ce projet"
    },
    card: {
      noDescription: "Aucune description pour l’instant.",
      export: "Exporter le skill {{name}}",
      exportTitle: "Exporter en paquet .skill",
      delete: "Supprimer le skill {{name}}",
      deleteTitle: "Supprimer le skill",
      open: "Ouvrir le skill {{name}}"
    },
    import: {
      scopeGlobal: "Tous les chats",
      scopeProject: "Ce projet",
      hintGlobal: "Installé pour tous les chats.",
      hintProject: "Installé uniquement dans le dossier du projet actuel.",
      formatsTitle: "Formats",
      formatsBody:
        "Un paquet .skill ou .zip au format Claude, un dossier de skill ou un simple fichier SKILL.md.",
      foundTitle: "Trouvé automatiquement",
      foundBody:
        "Mokun récupère aussi les skills de .mokun/skills et .claude/skills dans le projet, ainsi que de ~/.claude/skills, ~/.cursor/skills, ~/.agents et ~/.config/mokun/skills.",
      sourcesInfo: "Provenance des skills",
      title: "Ajouter un skill",
      installing: "Installation",
      installingTitle: "Installation du skill…",
      hint: "Déposez ici un fichier ou un dossier de skill, ou choisissez-en un.",
      scope: "Portée de l’installation",
      choose: "Choisir un fichier de paquet de skill",
      chooseButton: "Choisir…"
    },
    plugins: {
      urlLabel: "URL GitHub d’un plugin Claude Code",
      preview: "Aperçu",
      previewFailed: "Échec de l’aperçu",
      installFailed: "Échec de l’installation",
      uninstallFailed: "Échec de la désinstallation",
      pluginLabel: "Plugin {{name}}",
      components: "Composants",
      cancel: "Annuler",
      alreadyInstalled: "Déjà installé",
      install: "Installer le plugin",
      emptyTitle: "Aucun plugin installé par Mokun",
      emptyText:
        "Collez ci-dessus un lien GitHub vers un plugin Claude Code. Les plugins installés dans Claude Code se chargent d’eux-mêmes.",
      installedLabel: "Plugins installés",
      shadowed: "La copie de ce plugin dans Claude Code est utilisée à la place",
      uninstall: "Désinstaller"
    },
    files: {
      truncated: "tronqué",
      markdownView: "Vue Markdown",
      preview: "Aperçu",
      source: "Source",
      binaryTitle: "Fichier binaire",
      binaryMessage: "{{path}} fait {{size}} et ne peut pas être affiché en texte.",
      bytes_one: "{{count}} octet",
      bytes_many: "{{count}} d’octets",
      bytes_other: "{{count}} octets"
    },
    source: {
      project: "Ce projet",
      builtin: "Intégré",
      remote: "Distant",
      global: "Personnel · tous les chats",
      personal: "Personnel"
    },
    trigger: {
      slashAndAuto: "Commande slash + auto",
      auto: "Détection automatique"
    },
    detail: {
      label: "Skill {{name}}",
      backTitle: "Retour à tous les skills",
      back: "Skills",
      exporting: "Exportation…",
      export: "Exporter en .skill",
      deleteTitle: "Supprimer ce skill",
      dismissError: "Ignorer l’erreur",
      files: "Fichiers",
      loading: "Chargement…",
      tree: "Fichiers du skill",
      selectTitle: "Sélectionnez un fichier",
      selectText: "Choisissez un fichier dans l’arborescence pour afficher son contenu.",
      confirmTitle: "Supprimer « {{name}} » ?",
      confirmMessage:
        "Le dossier du skill sera définitivement supprimé du disque. Cette action est irréversible.",
      cancel: "Annuler",
      deleteSkill: "Supprimer le skill",
      exportFailed: "Échec de l’exportation.",
      deleteFailed: "Impossible de supprimer le skill.",
      fileGone: "Le fichier sélectionné n’est plus disponible.",
      readFailed: "Impossible de lire le fichier",
      listFailed: "Impossible de lister les fichiers du skill"
    },
    registry: {
      title: "Registre de skills skills.sh",
      count_one: "{{count}} skill",
      count_many: "{{count}} de skills",
      count_other: "{{count}} skills",
      installs_one: "{{count}} installation",
      installs_many: "{{count}} d’installations",
      installs_other: "{{count}} installations",
      intro:
        "Découvrez des skills de la communauté sur skills.sh. Un skill installé est disponible immédiatement, pensez donc à l’examiner avant.",
      search: "Rechercher dans le registre",
      clearSearch: "Effacer la recherche dans le registre",
      loading: "Chargement",
      unavailable: "Registre indisponible : {{error}}",
      empty: "Aucun skill trouvé : essayez un autre terme de recherche.",
      previous: "Précédent",
      next: "Suivant",
      page: "Page {{current}} sur {{total}}",
      cardLabel: "Skill {{name}}"
    },
    sheet: {
      securityWarnings:
        "Installé avec des avertissements de sécurité : examinez les scripts avant de l’activer.",
      scopeGlobal: "Tous les chats",
      scopeProject: "Ce projet",
      installTo: "Installer dans",
      scopeToggle: "Portée de l’installation {{scope}} : cliquez pour changer",
      openSkillsSh: "Ouvrir sur skills.sh",
      installLabel: "Installer le skill",
      install: "Installer",
      backLabel: "Retour aux détails du skill",
      back: "Retour",
      confirmLabel: "Confirmer l’installation du skill",
      installing: "Installation…",
      installSkill: "Installer le skill",
      dialogLabel: "Installer le skill {{name}}",
      noSource:
        "Ce skill n’a pas de dépôt source public et ne peut pas être installé automatiquement.",
      audits: "Audits de sécurité",
      auditPass: "Réussi",
      auditWarn: "Avertissement",
      auditFail: "Échec",
      reviewTitle: "À examiner avant l’activation",
      reviewBody:
        "Les skills peuvent demander à l’agent d’exécuter des commandes shell, de lire des fichiers et d’appeler des outils externes. N’installez que des skills d’auteurs de confiance.",
      readFirst: "Lisez toujours SKILL.md et les fichiers de scripts/ avant l’activation.",
      scanNote:
        "Mokun détecte les signaux d’alerte évidents, mais ne peut pas garantir la sécurité. Un skill installé est immédiatement disponible pour le modèle.",
      acknowledge: "Je comprends et j’examinerai le contenu du skill"
    }
  },
  "zh-Hans": {
    page: {
      title: "技能",
      description:
        "Mokun 会为某项任务调用的现成技能。在每个聊天中可用；项目可以添加自己的技能，或将其关闭。"
    },
    panel: {
      label: "技能面板",
      installed: "已安装",
      installedHelp: "安装在{{device}}或项目中的技能",
      browse: "浏览",
      browseHelp: "浏览 skills.sh 技能库",
      plugins: "插件",
      pluginsHelp: "从 GitHub 安装 Claude Code 插件"
    },
    list: {
      refresh: "刷新",
      filter: "筛选技能",
      searchPlaceholder: "搜索技能",
      clearSearch: "清除搜索",
      empty: "未找到技能——在上方添加一个技能，或在“浏览”中查找。",
      noMatches: "没有匹配的技能",
      label: "技能",
      installFailed: "安装失败。"
    },
    errors: {
      load: "无法加载技能",
      export: "无法导出 {{name}}",
      delete: "无法删除 {{name}}",
      update: "无法更改 {{name}}"
    },
    project: {
      title: "在此项目中",
      enable: "在此项目中开启或关闭 {{name}}"
    },
    card: {
      noDescription: "暂无描述。",
      export: "导出技能 {{name}}",
      exportTitle: "导出为 .skill 包",
      delete: "删除技能 {{name}}",
      deleteTitle: "删除技能",
      open: "打开技能 {{name}}"
    },
    import: {
      scopeGlobal: "所有聊天",
      scopeProject: "此项目",
      hintGlobal: "为所有聊天安装。",
      hintProject: "仅安装在当前项目文件夹中。",
      formatsTitle: "格式",
      formatsBody: "Claude 风格的 .skill 或 .zip 包、技能文件夹，或单个 SKILL.md 文件。",
      foundTitle: "自动发现",
      foundBody:
        "Mokun 还会读取项目中 .mokun/skills 和 .claude/skills 下的技能，以及 ~/.claude/skills、~/.cursor/skills、~/.agents 和 ~/.config/mokun/skills 中的技能。",
      sourcesInfo: "技能的来源",
      title: "添加技能",
      installing: "正在安装",
      installingTitle: "正在安装技能…",
      hint: "将技能文件或文件夹拖到此处，或选择一个。",
      scope: "安装范围",
      choose: "选择技能包文件",
      chooseButton: "选择…"
    },
    plugins: {
      urlLabel: "Claude Code 插件的 GitHub URL",
      preview: "预览",
      previewFailed: "预览失败",
      installFailed: "安装失败",
      uninstallFailed: "卸载失败",
      pluginLabel: "插件 {{name}}",
      components: "组件",
      cancel: "取消",
      alreadyInstalled: "已安装",
      install: "安装插件",
      emptyTitle: "暂无由 Mokun 安装的插件",
      emptyText:
        "在上方粘贴 Claude Code 插件的 GitHub 链接。在 Claude Code 中安装的插件会自动加载。",
      installedLabel: "已安装的插件",
      shadowed: "改为使用 Claude Code 中的此插件副本",
      uninstall: "卸载"
    },
    files: {
      truncated: "已截断",
      markdownView: "Markdown 视图",
      preview: "预览",
      source: "源代码",
      binaryTitle: "二进制文件",
      binaryMessage: "{{path}} 大小为 {{size}}，无法以文本形式预览。",
      bytes_other: "{{count}} 字节"
    },
    source: {
      project: "此项目",
      builtin: "内置",
      remote: "远程",
      global: "个人 · 所有聊天",
      personal: "个人"
    },
    trigger: {
      slashAndAuto: "斜杠命令 + 自动",
      auto: "自动检测"
    },
    detail: {
      label: "技能 {{name}}",
      backTitle: "返回所有技能",
      back: "技能",
      exporting: "正在导出…",
      export: "导出 .skill",
      deleteTitle: "删除此技能",
      dismissError: "关闭错误",
      files: "文件",
      loading: "正在加载…",
      tree: "技能文件",
      selectTitle: "选择文件",
      selectText: "从文件树中选择一个文件以查看其内容。",
      confirmTitle: "删除“{{name}}”？",
      confirmMessage: "这将从磁盘中永久删除该技能文件夹，且无法撤销。",
      cancel: "取消",
      deleteSkill: "删除技能",
      exportFailed: "导出失败。",
      deleteFailed: "无法删除该技能。",
      fileGone: "所选文件已不可用。",
      readFailed: "无法读取文件",
      listFailed: "无法列出技能文件"
    },
    registry: {
      title: "skills.sh 技能库",
      count_other: "{{count}} 个技能",
      installs_other: "{{count}} 次安装",
      intro: "从 skills.sh 发现社区技能。已安装的技能会立即可用，请先审核。",
      search: "搜索技能库",
      clearSearch: "清除技能库搜索",
      loading: "正在加载",
      unavailable: "技能库不可用——{{error}}",
      empty: "未找到技能——请尝试其他搜索词。",
      previous: "上一页",
      next: "下一页",
      page: "第 {{current}} 页，共 {{total}} 页",
      cardLabel: "技能 {{name}}"
    },
    sheet: {
      securityWarnings: "已安装，但存在安全警告——启用前请检查脚本。",
      scopeGlobal: "所有聊天",
      scopeProject: "此项目",
      installTo: "安装到",
      scopeToggle: "安装范围：{{scope}}——点击切换",
      openSkillsSh: "在 skills.sh 上打开",
      installLabel: "安装技能",
      install: "安装",
      backLabel: "返回技能详情",
      back: "返回",
      confirmLabel: "确认安装技能",
      installing: "正在安装…",
      installSkill: "安装技能",
      dialogLabel: "安装技能 {{name}}",
      noSource: "此技能没有公开的源代码仓库，无法自动安装。",
      audits: "安全审计",
      auditPass: "通过",
      auditWarn: "警告",
      auditFail: "失败",
      reviewTitle: "启用前请先审查",
      reviewBody:
        "技能可以指示智能体运行 Shell 命令、读取文件并调用外部工具。请只安装来自你信任的作者的技能。",
      readFirst: "启用前务必阅读 SKILL.md 以及 scripts/ 中的所有脚本。",
      scanNote: "Mokun 会扫描明显的风险迹象，但无法保证安全。已安装的技能会立即对模型可用。",
      acknowledge: "我已了解，并会审查该技能的内容"
    }
  },
  ja: {
    page: {
      title: "スキル",
      description:
        "Mokun がタスクに応じて使う、すぐ使えるノウハウです。すべてのチャットで使えます。プロジェクトは独自のものを追加したり、オフにしたりできます。"
    },
    panel: {
      label: "スキルパネル",
      installed: "インストール済み",
      installedHelp: "{{device}}またはプロジェクトにインストールされているスキル",
      browse: "ブラウズ",
      browseHelp: "skills.sh スキルレジストリをブラウズ",
      plugins: "プラグイン",
      pluginsHelp: "GitHub から Claude Code プラグインをインストール"
    },
    list: {
      refresh: "更新",
      filter: "スキルを絞り込む",
      searchPlaceholder: "スキルを検索",
      clearSearch: "検索をクリア",
      empty: "スキルが見つかりません。上でスキルを追加するか、「ブラウズ」で探してください。",
      noMatches: "一致するスキルはありません",
      label: "スキル",
      installFailed: "インストールに失敗しました。"
    },
    errors: {
      load: "スキルを読み込めませんでした",
      export: "{{name}} を書き出せませんでした",
      delete: "{{name}} を削除できませんでした",
      update: "{{name}} を変更できませんでした"
    },
    project: {
      title: "このプロジェクトで",
      enable: "このプロジェクトで {{name}} をオン／オフ"
    },
    card: {
      noDescription: "説明はまだありません。",
      export: "スキル {{name}} を書き出す",
      exportTitle: ".skill パッケージとして書き出す",
      delete: "スキル {{name}} を削除",
      deleteTitle: "スキルを削除",
      open: "スキル {{name}} を開く"
    },
    import: {
      scopeGlobal: "すべてのチャット",
      scopeProject: "このプロジェクト",
      hintGlobal: "すべてのチャットにインストールされます。",
      hintProject: "現在のプロジェクトフォルダにのみインストールされます。",
      formatsTitle: "形式",
      formatsBody:
        "Claude 形式の .skill または .zip パッケージ、スキルフォルダ、または単一の SKILL.md ファイル。",
      foundTitle: "自動検出",
      foundBody:
        "Mokun はプロジェクト内の .mokun/skills と .claude/skills、さらに ~/.claude/skills、~/.cursor/skills、~/.agents、~/.config/mokun/skills のスキルも読み込みます。",
      sourcesInfo: "スキルの入手元",
      title: "スキルを追加",
      installing: "インストール中",
      installingTitle: "スキルをインストールしています…",
      hint: "スキルのファイルかフォルダをここにドロップするか、選択してください。",
      scope: "インストール範囲",
      choose: "スキルパッケージファイルを選択",
      chooseButton: "選択…"
    },
    plugins: {
      urlLabel: "Claude Code プラグインの GitHub URL",
      preview: "プレビュー",
      previewFailed: "プレビューに失敗しました",
      installFailed: "インストールに失敗しました",
      uninstallFailed: "アンインストールに失敗しました",
      pluginLabel: "プラグイン {{name}}",
      components: "コンポーネント",
      cancel: "キャンセル",
      alreadyInstalled: "インストール済み",
      install: "プラグインをインストール",
      emptyTitle: "Mokun でインストールしたプラグインはありません",
      emptyText:
        "上に Claude Code プラグインの GitHub リンクを貼り付けてください。Claude Code でインストールしたプラグインは自動的に読み込まれます。",
      installedLabel: "インストール済みプラグイン",
      shadowed: "代わりに Claude Code 側のこのプラグインが使用されます",
      uninstall: "アンインストール"
    },
    files: {
      truncated: "切り詰め済み",
      markdownView: "Markdown 表示",
      preview: "プレビュー",
      source: "ソース",
      binaryTitle: "バイナリファイル",
      binaryMessage: "{{path}} は {{size}} のため、テキストとしてプレビューできません。",
      bytes_other: "{{count}} バイト"
    },
    source: {
      project: "このプロジェクト",
      builtin: "内蔵",
      remote: "リモート",
      global: "個人 · すべてのチャット",
      personal: "個人"
    },
    trigger: {
      slashAndAuto: "スラッシュコマンド＋自動",
      auto: "自動検出"
    },
    detail: {
      label: "スキル {{name}}",
      backTitle: "スキル一覧に戻る",
      back: "スキル",
      exporting: "書き出し中…",
      export: ".skill を書き出す",
      deleteTitle: "このスキルを削除",
      dismissError: "エラーを閉じる",
      files: "ファイル",
      loading: "読み込み中…",
      tree: "スキルのファイル",
      selectTitle: "ファイルを選択",
      selectText: "ツリーからファイルを選ぶと内容が表示されます。",
      confirmTitle: "「{{name}}」を削除しますか？",
      confirmMessage: "スキルフォルダがディスクから完全に削除されます。この操作は取り消せません。",
      cancel: "キャンセル",
      deleteSkill: "スキルを削除",
      exportFailed: "書き出しに失敗しました。",
      deleteFailed: "スキルを削除できませんでした。",
      fileGone: "選択したファイルは利用できなくなりました。",
      readFailed: "ファイルを読み込めませんでした",
      listFailed: "スキルのファイルの一覧を取得できませんでした"
    },
    registry: {
      title: "skills.sh スキルレジストリ",
      count_other: "{{count}} 件のスキル",
      installs_other: "{{count}} 回のインストール",
      intro:
        "skills.sh でコミュニティのスキルを探せます。インストールしたスキルはすぐに使えるので、先に確認してください。",
      search: "レジストリを検索",
      clearSearch: "レジストリの検索をクリア",
      loading: "読み込み中",
      unavailable: "レジストリを利用できません：{{error}}",
      empty: "スキルが見つかりません。別の検索語をお試しください。",
      previous: "前へ",
      next: "次へ",
      page: "ページ {{current}} / {{total}}",
      cardLabel: "スキル {{name}}"
    },
    sheet: {
      securityWarnings:
        "セキュリティ警告付きでインストールされました。有効にする前にスクリプトを確認してください。",
      scopeGlobal: "すべてのチャット",
      scopeProject: "このプロジェクト",
      installTo: "インストール先",
      scopeToggle: "インストール範囲：{{scope}}。クリックで切り替え",
      openSkillsSh: "skills.sh で開く",
      installLabel: "スキルをインストール",
      install: "インストール",
      backLabel: "スキルの詳細に戻る",
      back: "戻る",
      confirmLabel: "スキルをインストールする",
      installing: "インストール中…",
      installSkill: "スキルをインストール",
      dialogLabel: "スキル {{name}} をインストール",
      noSource: "このスキルには公開ソースリポジトリがないため、自動でインストールできません。",
      audits: "セキュリティ監査",
      auditPass: "合格",
      auditWarn: "警告",
      auditFail: "失敗",
      reviewTitle: "有効にする前に確認してください",
      reviewBody:
        "スキルはエージェントにシェルコマンドの実行、ファイルの読み取り、外部ツールの呼び出しを指示できます。信頼できる作者のスキルだけをインストールしてください。",
      readFirst: "有効にする前に、必ず SKILL.md と scripts/ 内のファイルを読んでください。",
      scanNote:
        "Mokun は明らかな危険信号をスキャンしますが、安全性を保証することはできません。インストールしたスキルはすぐにモデルが使えるようになります。",
      acknowledge: "理解しました。スキルの内容を確認します"
    }
  }
};
