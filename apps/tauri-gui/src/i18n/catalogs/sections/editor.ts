import type { SectionCatalogs } from "../section.js";

const en = {
  hide: "Hide editor",
  label: "Editor",
  empty: "No file open",
  emptyHint: "Open a file from the explorer, or press {{shortcut}} to go to a file.",
  goToFile: "Go to file…",
  actions: {
    label: "Editor actions",
    save: "Save",
    reload: "Reload from disk",
    find: "Find…",
    findReplace: "Find and replace…",
    gotoLine: "Go to line…",
    toggleComment: "Toggle line comment",
    wordWrap: "Word wrap",
    closeAll: "Close all tabs",
    reloadTitle: "Discard unsaved changes?",
    reloadMessage: "{{name}} has unsaved edits. Reloading replaces them with the file on disk."
  },
  image: "Image",
  plainText: "Plain text",
  placeholder: {
    opening: "Opening…",
    tooLarge: "This file is too large to open in the editor",
    tooLargeDetail: "The editor opens text files up to 4 MB.",
    tooLargeDetailSized: "{{size}} — the editor opens text files up to 4 MB.",
    binary: "This file is not displayed because it is binary",
    openFailed: "Could not open {{name}}",
    openExternal: "Open in external app"
  },
  preview: {
    markdown: "Markdown preview",
    image: "Image preview",
    imageFailed: "This image could not be decoded.",
    svgFallback: "SVG"
  },
  breadcrumb: {
    label: "File path",
    reveal: "Reveal {{folder}} in the explorer"
  },
  view: {
    label: "Preview mode",
    code: "Code",
    split: "Split",
    preview: "Preview"
  },
  status: {
    label: "Editor status",
    save: "Save",
    goToLine: "Go to line ({{shortcut}})",
    wordWrap: "Toggle word wrap",
    tabSize: "Tab size: {{size}}",
    spaces: "Spaces: {{size}}",
    cursor: "Ln {{line}}, Col {{column}}",
    cursorSelected: "Ln {{line}}, Col {{column}} ({{selected}} selected)",
    cursorSelections_one: "Ln {{line}}, Col {{column}} ({{count}} selection)",
    cursorSelections_other: "Ln {{line}}, Col {{column}} ({{count}} selections)",
    cursorSelectionsSelected_one:
      "Ln {{line}}, Col {{column}} ({{count}} selection, {{selected}} selected)",
    cursorSelectionsSelected_other:
      "Ln {{line}}, Col {{column}} ({{count}} selections, {{selected}} selected)",
    saving: "Saving…",
    saved: "Saved",
    unsaved: "Unsaved changes",
    unsavedBadge: "Unsaved",
    saveFailed: "Save failed"
  },
  tabs: {
    label: "Open editors",
    tabUnsaved: "{{path}} (unsaved)",
    tabPreview: "{{path}} (preview)",
    tabUnsavedPreview: "{{path}} (unsaved) (preview)",
    previewTitle: "{{path}} — preview (double-click to keep open)",
    close: "Close {{name}}",
    closeUnsaved: "Close (unsaved changes)",
    closeShortcut: "Close ({{shortcut}})",
    menu: "Tab actions for {{path}}"
  },
  tabMenu: {
    close: "Close",
    closeOthers: "Close others",
    closeRight: "Close to the right",
    closeSaved: "Close saved",
    closeAll: "Close all",
    copyPath: "Copy path",
    copyRelativePath: "Copy relative path",
    keepOpen: "Keep open",
    reveal: "Show in the file list"
  },
  banner: {
    conflict:
      "Changed on disk since you opened it. Reload the disk version or overwrite it with yours.",
    changed: "Changed on disk. Reload the new version or keep your unsaved edits.",
    deleted: "Deleted from disk. The editor keeps this buffer — save to recreate the file.",
    overwrite: "Overwrite",
    keepMine: "Keep mine",
    dismiss: "Dismiss"
  },
  closeDialog: {
    titleOne: "Do you want to save the changes you made to {{name}}?",
    titleMany_one: "Do you want to save the changes to {{count}} file?",
    titleMany_other: "Do you want to save the changes to {{count}} files?",
    message: "Your changes will be lost if you don't save them.",
    cancel: "Cancel",
    dontSave: "Don't save",
    save: "Save"
  },
  quitDialog: {
    workingTitle: "Mokun is still working",
    working: "Quitting stops the task in progress.",
    workingWindows: "Exiting stops the task in progress.",
    workingRestart: "Restarting stops the task in progress.",
    runs: {
      title: "Something is still running",
      stops: "Quitting stops this:",
      stopsWindows: "Exiting stops this:",
      stopsRestart: "Restarting stops this:",
      untitled: "An untitled chat",
      chat: "Chat: {{name}}",
      command: "Command: {{name}}",
      terminal: "Terminal: {{name}}",
      download: "Download: {{name}}"
    },
    title: "Quit with unsaved changes?",
    message: "These files have edits that are not saved: {{names}}. Quitting throws them away.",
    messageNoNames: "These files have edits that are not saved. Quitting throws them away.",
    cancel: "Cancel",
    quit: "Quit without saving",
    titleWindows: "Exit with unsaved changes?",
    messageWindows:
      "These files have edits that are not saved: {{names}}. Exiting throws them away.",
    messageNoNamesWindows: "These files have edits that are not saved. Exiting throws them away.",
    quitWindows: "Exit without saving",
    restartTitle: "Restart with unsaved changes?",
    restartMessage:
      "Mokun restarts to install the update. These files have edits that are not saved: {{names}}. Restarting throws them away.",
    restartMessageNoNames:
      "Mokun restarts to install the update. There are edits that are not saved. Restarting throws them away."
  },
  quickOpen: {
    title: "Go to file",
    search: "Go to file… (append :line to jump)",
    line: "Line {{line}}",
    results: "Matching files",
    recent: "Recently opened",
    unavailable: "File search is unavailable.",
    noMatch: "No matching files.",
    hint: "Type to search files by name or path."
  }
} as const;

export const editor: SectionCatalogs<typeof en> = {
  en,
  de: {
    hide: "Editor ausblenden",
    label: "Editor",
    empty: "Keine Datei geöffnet",
    emptyHint:
      "Öffne eine Datei im Explorer oder drücke {{shortcut}}, um zu einer Datei zu wechseln.",
    goToFile: "Gehe zu Datei…",
    actions: {
      label: "Editor-Aktionen",
      save: "Speichern",
      reload: "Von der Festplatte neu laden",
      find: "Suchen…",
      findReplace: "Suchen und Ersetzen…",
      gotoLine: "Gehe zu Zeile…",
      toggleComment: "Zeilenkommentar ein/aus",
      wordWrap: "Zeilenumbruch",
      closeAll: "Alle Tabs schließen",
      reloadTitle: "Nicht gespeicherte Änderungen verwerfen?",
      reloadMessage:
        "{{name}} hat nicht gespeicherte Änderungen. Beim Neuladen werden sie durch die Datei auf der Festplatte ersetzt."
    },
    image: "Bild",
    plainText: "Nur Text",
    placeholder: {
      opening: "Wird geöffnet…",
      tooLarge: "Diese Datei ist zu groß für den Editor",
      tooLargeDetail: "Der Editor öffnet Textdateien bis 4 MB.",
      tooLargeDetailSized: "{{size}} – der Editor öffnet Textdateien bis 4 MB.",
      binary: "Diese Datei wird nicht angezeigt, weil sie binär ist",
      openFailed: "{{name}} konnte nicht geöffnet werden",
      openExternal: "In externer App öffnen"
    },
    preview: {
      markdown: "Markdown-Vorschau",
      image: "Bildvorschau",
      imageFailed: "Dieses Bild konnte nicht dekodiert werden.",
      svgFallback: "SVG"
    },
    breadcrumb: {
      label: "Dateipfad",
      reveal: "{{folder}} im Explorer anzeigen"
    },
    view: {
      label: "Vorschaumodus",
      code: "Code",
      split: "Geteilt",
      preview: "Vorschau"
    },
    status: {
      label: "Editor-Status",
      save: "Speichern",
      goToLine: "Gehe zu Zeile ({{shortcut}})",
      wordWrap: "Zeilenumbruch ein/aus",
      tabSize: "Tabgröße: {{size}}",
      spaces: "Leerzeichen: {{size}}",
      cursor: "Z. {{line}}, Sp. {{column}}",
      cursorSelected: "Z. {{line}}, Sp. {{column}} ({{selected}} ausgewählt)",
      cursorSelections_one: "Z. {{line}}, Sp. {{column}} ({{count}} Auswahl)",
      cursorSelections_other: "Z. {{line}}, Sp. {{column}} ({{count}} Auswahlen)",
      cursorSelectionsSelected_one:
        "Z. {{line}}, Sp. {{column}} ({{count}} Auswahl, {{selected}} ausgewählt)",
      cursorSelectionsSelected_other:
        "Z. {{line}}, Sp. {{column}} ({{count}} Auswahlen, {{selected}} ausgewählt)",
      saving: "Wird gespeichert…",
      saved: "Gespeichert",
      unsaved: "Nicht gespeicherte Änderungen",
      unsavedBadge: "Nicht gespeichert",
      saveFailed: "Speichern fehlgeschlagen"
    },
    tabs: {
      label: "Geöffnete Editoren",
      tabUnsaved: "{{path}} (nicht gespeichert)",
      tabPreview: "{{path}} (Vorschau)",
      tabUnsavedPreview: "{{path}} (nicht gespeichert) (Vorschau)",
      previewTitle: "{{path}} – Vorschau (Doppelklick, um sie offen zu halten)",
      close: "{{name}} schließen",
      closeUnsaved: "Schließen (nicht gespeicherte Änderungen)",
      closeShortcut: "Schließen ({{shortcut}})",
      menu: "Tab-Aktionen für {{path}}"
    },
    tabMenu: {
      close: "Schließen",
      closeOthers: "Andere schließen",
      closeRight: "Rechts davon schließen",
      closeSaved: "Gespeicherte schließen",
      closeAll: "Alle schließen",
      copyPath: "Pfad kopieren",
      copyRelativePath: "Relativen Pfad kopieren",
      keepOpen: "Offen lassen",
      reveal: "In der Dateiliste anzeigen"
    },
    banner: {
      conflict:
        "Seit dem Öffnen auf der Festplatte geändert. Lade die Version von der Festplatte neu oder überschreibe sie mit deiner.",
      changed:
        "Auf der Festplatte geändert. Lade die neue Version oder behalte deine nicht gespeicherten Änderungen.",
      deleted:
        "Von der Festplatte gelöscht. Der Editor behält den Inhalt – speichere, um die Datei neu anzulegen.",
      overwrite: "Überschreiben",
      keepMine: "Meine behalten",
      dismiss: "Ausblenden"
    },
    closeDialog: {
      titleOne: "Möchtest du die Änderungen an {{name}} speichern?",
      titleMany_one: "Möchtest du die Änderungen an {{count}} Datei speichern?",
      titleMany_other: "Möchtest du die Änderungen an {{count}} Dateien speichern?",
      message: "Deine Änderungen gehen verloren, wenn du sie nicht speicherst.",
      cancel: "Abbrechen",
      dontSave: "Nicht speichern",
      save: "Speichern"
    },
    quitDialog: {
      workingTitle: "Mokun arbeitet noch",
      working: "Beim Beenden bricht die laufende Aufgabe ab.",
      workingWindows: "Beim Beenden bricht die laufende Aufgabe ab.",
      workingRestart: "Beim Neustart bricht die laufende Aufgabe ab.",
      runs: {
        title: "Es läuft noch etwas",
        stops: "Beim Beenden bricht ab:",
        stopsWindows: "Beim Beenden bricht ab:",
        stopsRestart: "Beim Neustart bricht ab:",
        untitled: "Ein Chat ohne Titel",
        chat: "Chat: {{name}}",
        command: "Befehl: {{name}}",
        terminal: "Terminal: {{name}}",
        download: "Download: {{name}}"
      },
      title: "Mit nicht gespeicherten Änderungen beenden?",
      message:
        "Diese Dateien haben nicht gespeicherte Änderungen: {{names}}. Beim Beenden gehen sie verloren.",
      messageNoNames: "Es gibt nicht gespeicherte Änderungen. Beim Beenden gehen sie verloren.",
      cancel: "Abbrechen",
      quit: "Ohne Speichern beenden",
      titleWindows: "Mit nicht gespeicherten Änderungen beenden?",
      messageWindows:
        "Diese Dateien haben nicht gespeicherte Änderungen: {{names}}. Beim Beenden gehen sie verloren.",
      messageNoNamesWindows:
        "Es gibt nicht gespeicherte Änderungen. Beim Beenden gehen sie verloren.",
      quitWindows: "Ohne Speichern beenden",
      restartTitle: "Mit nicht gespeicherten Änderungen neu starten?",
      restartMessage:
        "Mokun startet neu, um das Update zu installieren. Diese Dateien haben nicht gespeicherte Änderungen: {{names}}. Beim Neustart gehen sie verloren.",
      restartMessageNoNames:
        "Mokun startet neu, um das Update zu installieren. Es gibt nicht gespeicherte Änderungen. Beim Neustart gehen sie verloren."
    },
    quickOpen: {
      title: "Gehe zu Datei",
      search: "Gehe zu Datei… (:Zeile anhängen, um hinzuspringen)",
      line: "Zeile {{line}}",
      results: "Passende Dateien",
      recent: "Zuletzt geöffnet",
      unavailable: "Die Dateisuche ist nicht verfügbar.",
      noMatch: "Keine passenden Dateien.",
      hint: "Tippe, um Dateien nach Name oder Pfad zu suchen."
    }
  },
  es: {
    hide: "Ocultar editor",
    label: "Editor",
    empty: "No hay ningún archivo abierto",
    emptyHint: "Abre un archivo desde el explorador o pulsa {{shortcut}} para ir a un archivo.",
    goToFile: "Ir al archivo…",
    actions: {
      label: "Acciones del editor",
      save: "Guardar",
      reload: "Recargar desde el disco",
      find: "Buscar…",
      findReplace: "Buscar y reemplazar…",
      gotoLine: "Ir a la línea…",
      toggleComment: "Activar/desactivar comentario de línea",
      wordWrap: "Ajuste de línea",
      closeAll: "Cerrar todas las pestañas",
      reloadTitle: "¿Descartar los cambios sin guardar?",
      reloadMessage:
        "{{name}} tiene cambios sin guardar. Al recargar, se reemplazan por el archivo del disco."
    },
    image: "Imagen",
    plainText: "Texto sin formato",
    placeholder: {
      opening: "Abriendo…",
      tooLarge: "Este archivo es demasiado grande para abrirlo en el editor",
      tooLargeDetail: "El editor abre archivos de texto de hasta 4 MB.",
      tooLargeDetailSized: "{{size}}: el editor abre archivos de texto de hasta 4 MB.",
      binary: "Este archivo no se muestra porque es binario",
      openFailed: "No se pudo abrir {{name}}",
      openExternal: "Abrir en una app externa"
    },
    preview: {
      markdown: "Vista previa de Markdown",
      image: "Vista previa de imagen",
      imageFailed: "No se pudo decodificar esta imagen.",
      svgFallback: "SVG"
    },
    breadcrumb: {
      label: "Ruta del archivo",
      reveal: "Mostrar {{folder}} en el explorador"
    },
    view: {
      label: "Modo de vista previa",
      code: "Código",
      split: "Dividida",
      preview: "Vista previa"
    },
    status: {
      label: "Estado del editor",
      save: "Guardar",
      goToLine: "Ir a la línea ({{shortcut}})",
      wordWrap: "Activar/desactivar ajuste de línea",
      tabSize: "Tamaño de tabulación: {{size}}",
      spaces: "Espacios: {{size}}",
      cursor: "Lín. {{line}}, col. {{column}}",
      cursorSelected: "Lín. {{line}}, col. {{column}} ({{selected}} seleccionados)",
      cursorSelections_one: "Lín. {{line}}, col. {{column}} ({{count}} selección)",
      cursorSelections_many: "Lín. {{line}}, col. {{column}} ({{count}} de selecciones)",
      cursorSelections_other: "Lín. {{line}}, col. {{column}} ({{count}} selecciones)",
      cursorSelectionsSelected_one:
        "Lín. {{line}}, col. {{column}} ({{count}} selección, {{selected}} seleccionados)",
      cursorSelectionsSelected_many:
        "Lín. {{line}}, col. {{column}} ({{count}} de selecciones, {{selected}} seleccionados)",
      cursorSelectionsSelected_other:
        "Lín. {{line}}, col. {{column}} ({{count}} selecciones, {{selected}} seleccionados)",
      saving: "Guardando…",
      saved: "Guardado",
      unsaved: "Cambios sin guardar",
      unsavedBadge: "Sin guardar",
      saveFailed: "No se pudo guardar"
    },
    tabs: {
      label: "Editores abiertos",
      tabUnsaved: "{{path}} (sin guardar)",
      tabPreview: "{{path}} (vista previa)",
      tabUnsavedPreview: "{{path}} (sin guardar) (vista previa)",
      previewTitle: "{{path}}: vista previa (haz doble clic para mantenerla abierta)",
      close: "Cerrar {{name}}",
      closeUnsaved: "Cerrar (cambios sin guardar)",
      closeShortcut: "Cerrar ({{shortcut}})",
      menu: "Acciones de pestaña para {{path}}"
    },
    tabMenu: {
      close: "Cerrar",
      closeOthers: "Cerrar las demás",
      closeRight: "Cerrar las de la derecha",
      closeSaved: "Cerrar las guardadas",
      closeAll: "Cerrar todas",
      copyPath: "Copiar ruta",
      copyRelativePath: "Copiar ruta relativa",
      keepOpen: "Mantener abierto",
      reveal: "Mostrar en la lista de archivos"
    },
    banner: {
      conflict:
        "Cambió en el disco desde que lo abriste. Recarga la versión del disco o sobrescríbela con la tuya.",
      changed: "Cambió en el disco. Recarga la nueva versión o conserva tus cambios sin guardar.",
      deleted:
        "Se eliminó del disco. El editor conserva este contenido: guárdalo para volver a crear el archivo.",
      overwrite: "Sobrescribir",
      keepMine: "Conservar la mía",
      dismiss: "Descartar"
    },
    closeDialog: {
      titleOne: "¿Quieres guardar los cambios que hiciste en {{name}}?",
      titleMany_one: "¿Quieres guardar los cambios de {{count}} archivo?",
      titleMany_many: "¿Quieres guardar los cambios de {{count}} de archivos?",
      titleMany_other: "¿Quieres guardar los cambios de {{count}} archivos?",
      message: "Si no los guardas, perderás los cambios.",
      cancel: "Cancelar",
      dontSave: "No guardar",
      save: "Guardar"
    },
    quitDialog: {
      workingTitle: "Mokun sigue trabajando",
      working: "Al salir se detiene la tarea en curso.",
      workingWindows: "Al salir se detiene la tarea en curso.",
      workingRestart: "Al reiniciar se detiene la tarea en curso.",
      runs: {
        title: "Aún hay algo en ejecución",
        stops: "Al salir se detiene esto:",
        stopsWindows: "Al salir se detiene esto:",
        stopsRestart: "Al reiniciar se detiene esto:",
        untitled: "Un chat sin título",
        chat: "Chat: {{name}}",
        command: "Comando: {{name}}",
        terminal: "Terminal: {{name}}",
        download: "Descarga: {{name}}"
      },
      title: "¿Salir con cambios sin guardar?",
      message: "Estos archivos tienen cambios sin guardar: {{names}}. Al salir se perderán.",
      messageNoNames: "Hay cambios sin guardar. Al salir se perderán.",
      cancel: "Cancelar",
      quit: "Salir sin guardar",
      titleWindows: "¿Salir con cambios sin guardar?",
      messageWindows: "Estos archivos tienen cambios sin guardar: {{names}}. Al salir se perderán.",
      messageNoNamesWindows: "Hay cambios sin guardar. Al salir se perderán.",
      quitWindows: "Salir sin guardar",
      restartTitle: "¿Reiniciar con cambios sin guardar?",
      restartMessage:
        "Mokun se reinicia para instalar la actualización. Estos archivos tienen cambios sin guardar: {{names}}. Al reiniciar se perderán.",
      restartMessageNoNames:
        "Mokun se reinicia para instalar la actualización. Hay cambios sin guardar. Al reiniciar se perderán."
    },
    quickOpen: {
      title: "Ir al archivo",
      search: "Ir al archivo… (añade :línea para saltar)",
      line: "Línea {{line}}",
      results: "Archivos coincidentes",
      recent: "Abiertos recientemente",
      unavailable: "La búsqueda de archivos no está disponible.",
      noMatch: "Ningún archivo coincide.",
      hint: "Escribe para buscar archivos por nombre o ruta."
    }
  },
  fr: {
    hide: "Masquer l’éditeur",
    label: "Éditeur",
    empty: "Aucun fichier ouvert",
    emptyHint:
      "Ouvrez un fichier depuis l’explorateur ou appuyez sur {{shortcut}} pour accéder à un fichier.",
    goToFile: "Aller au fichier…",
    actions: {
      label: "Actions de l’éditeur",
      save: "Enregistrer",
      reload: "Recharger depuis le disque",
      find: "Rechercher…",
      findReplace: "Rechercher et remplacer…",
      gotoLine: "Aller à la ligne…",
      toggleComment: "Activer/désactiver le commentaire de ligne",
      wordWrap: "Retour à la ligne",
      closeAll: "Fermer tous les onglets",
      reloadTitle: "Abandonner les modifications non enregistrées ?",
      reloadMessage:
        "{{name}} contient des modifications non enregistrées. Le rechargement les remplace par le fichier présent sur le disque."
    },
    image: "Image",
    plainText: "Texte brut",
    placeholder: {
      opening: "Ouverture…",
      tooLarge: "Ce fichier est trop volumineux pour être ouvert dans l’éditeur",
      tooLargeDetail: "L’éditeur ouvre les fichiers texte jusqu’à 4 Mo.",
      tooLargeDetailSized: "{{size}} — l’éditeur ouvre les fichiers texte jusqu’à 4 Mo.",
      binary: "Ce fichier n’est pas affiché, car il est binaire",
      openFailed: "Impossible d’ouvrir {{name}}",
      openExternal: "Ouvrir dans une app externe"
    },
    preview: {
      markdown: "Aperçu Markdown",
      image: "Aperçu de l’image",
      imageFailed: "Impossible de décoder cette image.",
      svgFallback: "SVG"
    },
    breadcrumb: {
      label: "Chemin du fichier",
      reveal: "Afficher {{folder}} dans l’explorateur"
    },
    view: {
      label: "Mode d’aperçu",
      code: "Code",
      split: "Côte à côte",
      preview: "Aperçu"
    },
    status: {
      label: "État de l’éditeur",
      save: "Enregistrer",
      goToLine: "Aller à la ligne ({{shortcut}})",
      wordWrap: "Activer/désactiver le retour à la ligne",
      tabSize: "Taille de tabulation : {{size}}",
      spaces: "Espaces : {{size}}",
      cursor: "Ln {{line}}, Col {{column}}",
      cursorSelected: "Ln {{line}}, col {{column}} ({{selected}} sélectionnés)",
      cursorSelections_one: "Ln {{line}}, col {{column}} ({{count}} sélection)",
      cursorSelections_many: "Ln {{line}}, col {{column}} ({{count}} de sélections)",
      cursorSelections_other: "Ln {{line}}, col {{column}} ({{count}} sélections)",
      cursorSelectionsSelected_one:
        "Ln {{line}}, col {{column}} ({{count}} sélection, {{selected}} sélectionnés)",
      cursorSelectionsSelected_many:
        "Ln {{line}}, col {{column}} ({{count}} de sélections, {{selected}} sélectionnés)",
      cursorSelectionsSelected_other:
        "Ln {{line}}, col {{column}} ({{count}} sélections, {{selected}} sélectionnés)",
      saving: "Enregistrement…",
      saved: "Enregistré",
      unsaved: "Modifications non enregistrées",
      unsavedBadge: "Non enregistré",
      saveFailed: "Échec de l’enregistrement"
    },
    tabs: {
      label: "Éditeurs ouverts",
      tabUnsaved: "{{path}} (non enregistré)",
      tabPreview: "{{path}} (aperçu)",
      tabUnsavedPreview: "{{path}} (non enregistré) (aperçu)",
      previewTitle: "{{path}} — aperçu (double-cliquez pour le garder ouvert)",
      close: "Fermer {{name}}",
      closeUnsaved: "Fermer (modifications non enregistrées)",
      closeShortcut: "Fermer ({{shortcut}})",
      menu: "Actions de l’onglet {{path}}"
    },
    tabMenu: {
      close: "Fermer",
      closeOthers: "Fermer les autres",
      closeRight: "Fermer les onglets à droite",
      closeSaved: "Fermer les onglets enregistrés",
      closeAll: "Tout fermer",
      copyPath: "Copier le chemin",
      copyRelativePath: "Copier le chemin relatif",
      keepOpen: "Garder ouvert",
      reveal: "Afficher dans la liste des fichiers"
    },
    banner: {
      conflict:
        "Modifié sur le disque depuis son ouverture. Rechargez la version du disque ou remplacez-la par la vôtre.",
      changed:
        "Modifié sur le disque. Rechargez la nouvelle version ou conservez vos modifications non enregistrées.",
      deleted:
        "Supprimé du disque. L’éditeur conserve ce contenu — enregistrez pour recréer le fichier.",
      overwrite: "Écraser",
      keepMine: "Garder la mienne",
      dismiss: "Ignorer"
    },
    closeDialog: {
      titleOne: "Voulez-vous enregistrer les modifications apportées à {{name}} ?",
      titleMany_one: "Voulez-vous enregistrer les modifications de {{count}} fichier ?",
      titleMany_many: "Voulez-vous enregistrer les modifications de {{count}} de fichiers ?",
      titleMany_other: "Voulez-vous enregistrer les modifications de {{count}} fichiers ?",
      message: "Vos modifications seront perdues si vous ne les enregistrez pas.",
      cancel: "Annuler",
      dontSave: "Ne pas enregistrer",
      save: "Enregistrer"
    },
    quitDialog: {
      workingTitle: "Mokun travaille encore",
      working: "Quitter arrête la tâche en cours.",
      workingWindows: "Quitter arrête la tâche en cours.",
      workingRestart: "Redémarrer arrête la tâche en cours.",
      runs: {
        title: "Quelque chose est encore en cours",
        stops: "Quitter arrête ceci :",
        stopsWindows: "Quitter arrête ceci :",
        stopsRestart: "Redémarrer arrête ceci :",
        untitled: "Un chat sans titre",
        chat: "Chat : {{name}}",
        command: "Commande : {{name}}",
        terminal: "Terminal : {{name}}",
        download: "Téléchargement : {{name}}"
      },
      title: "Quitter avec des modifications non enregistrées ?",
      message:
        "Ces fichiers contiennent des modifications non enregistrées : {{names}}. Quitter les supprime.",
      messageNoNames: "Des modifications ne sont pas enregistrées. Quitter les supprime.",
      cancel: "Annuler",
      quit: "Quitter sans enregistrer",
      titleWindows: "Quitter avec des modifications non enregistrées ?",
      messageWindows:
        "Ces fichiers contiennent des modifications non enregistrées : {{names}}. Quitter les supprime.",
      messageNoNamesWindows: "Des modifications ne sont pas enregistrées. Quitter les supprime.",
      quitWindows: "Quitter sans enregistrer",
      restartTitle: "Redémarrer avec des modifications non enregistrées ?",
      restartMessage:
        "Mokun redémarre pour installer la mise à jour. Ces fichiers contiennent des modifications non enregistrées : {{names}}. Redémarrer les supprime.",
      restartMessageNoNames:
        "Mokun redémarre pour installer la mise à jour. Des modifications ne sont pas enregistrées. Redémarrer les supprime."
    },
    quickOpen: {
      title: "Aller au fichier",
      search: "Aller au fichier… (ajoutez :ligne pour y sauter)",
      line: "Ligne {{line}}",
      results: "Fichiers correspondants",
      recent: "Ouverts récemment",
      unavailable: "La recherche de fichiers n’est pas disponible.",
      noMatch: "Aucun fichier correspondant.",
      hint: "Tapez pour rechercher des fichiers par nom ou chemin."
    }
  },
  "zh-Hans": {
    hide: "隐藏编辑器",
    label: "编辑器",
    empty: "未打开文件",
    emptyHint: "从资源管理器中打开文件，或按 {{shortcut}} 转到文件。",
    goToFile: "转到文件…",
    actions: {
      label: "编辑器操作",
      save: "保存",
      reload: "从磁盘重新加载",
      find: "查找…",
      findReplace: "查找和替换…",
      gotoLine: "转到行…",
      toggleComment: "切换行注释",
      wordWrap: "自动换行",
      closeAll: "关闭所有标签页",
      reloadTitle: "放弃未保存的更改？",
      reloadMessage: "{{name}} 有未保存的修改。重新加载会用磁盘上的文件替换这些修改。"
    },
    image: "图片",
    plainText: "纯文本",
    placeholder: {
      opening: "正在打开…",
      tooLarge: "此文件过大，无法在编辑器中打开",
      tooLargeDetail: "编辑器可打开不超过 4 MB 的文本文件。",
      tooLargeDetailSized: "{{size}}——编辑器可打开不超过 4 MB 的文本文件。",
      binary: "此文件是二进制文件，因此不予显示",
      openFailed: "无法打开 {{name}}",
      openExternal: "在外部应用中打开"
    },
    preview: {
      markdown: "Markdown 预览",
      image: "图片预览",
      imageFailed: "无法解码此图片。",
      svgFallback: "SVG"
    },
    breadcrumb: {
      label: "文件路径",
      reveal: "在资源管理器中显示 {{folder}}"
    },
    view: {
      label: "预览模式",
      code: "代码",
      split: "分栏",
      preview: "预览"
    },
    status: {
      label: "编辑器状态",
      save: "保存",
      goToLine: "转到行（{{shortcut}}）",
      wordWrap: "切换自动换行",
      tabSize: "制表符宽度：{{size}}",
      spaces: "空格：{{size}}",
      cursor: "行 {{line}}，列 {{column}}",
      cursorSelected: "行 {{line}}，列 {{column}}（已选择 {{selected}} 个字符）",
      cursorSelections_other: "行 {{line}}，列 {{column}}（{{count}} 个选区）",
      cursorSelectionsSelected_other:
        "行 {{line}}，列 {{column}}（{{count}} 个选区，已选择 {{selected}} 个字符）",
      saving: "正在保存…",
      saved: "已保存",
      unsaved: "未保存的更改",
      unsavedBadge: "未保存",
      saveFailed: "保存失败"
    },
    tabs: {
      label: "打开的编辑器",
      tabUnsaved: "{{path}}（未保存）",
      tabPreview: "{{path}}（预览）",
      tabUnsavedPreview: "{{path}}（未保存）（预览）",
      previewTitle: "{{path}}——预览（双击以保持打开）",
      close: "关闭 {{name}}",
      closeUnsaved: "关闭（有未保存的更改）",
      closeShortcut: "关闭（{{shortcut}}）",
      menu: "{{path}} 的标签页操作"
    },
    tabMenu: {
      close: "关闭",
      closeOthers: "关闭其他",
      closeRight: "关闭右侧",
      closeSaved: "关闭已保存",
      closeAll: "全部关闭",
      copyPath: "复制路径",
      copyRelativePath: "复制相对路径",
      keepOpen: "保持打开",
      reveal: "在文件列表中显示"
    },
    banner: {
      conflict: "打开后磁盘上的文件已更改。请重新加载磁盘上的版本，或用你的版本覆盖它。",
      changed: "磁盘上的文件已更改。请重新加载新版本，或保留你未保存的编辑。",
      deleted: "已从磁盘中删除。编辑器会保留当前内容——保存即可重新创建该文件。",
      overwrite: "覆盖",
      keepMine: "保留我的版本",
      dismiss: "关闭"
    },
    closeDialog: {
      titleOne: "要保存对 {{name}} 所做的更改吗？",
      titleMany_other: "要保存对 {{count}} 个文件的更改吗？",
      message: "如果不保存，你的更改将会丢失。",
      cancel: "取消",
      dontSave: "不保存",
      save: "保存"
    },
    quitDialog: {
      workingTitle: "Mokun 仍在工作",
      working: "退出会停止正在进行的任务。",
      workingWindows: "退出会停止正在进行的任务。",
      workingRestart: "重新启动会停止正在进行的任务。",
      runs: {
        title: "仍有内容在运行",
        stops: "退出会停止以下内容：",
        stopsWindows: "退出会停止以下内容：",
        stopsRestart: "重新启动会停止以下内容：",
        untitled: "一个无标题的聊天",
        chat: "聊天：{{name}}",
        command: "命令：{{name}}",
        terminal: "终端：{{name}}",
        download: "下载：{{name}}"
      },
      title: "要在有未保存的更改时退出吗？",
      message: "以下文件有未保存的编辑：{{names}}。退出将丢弃这些编辑。",
      messageNoNames: "有未保存的编辑。退出将丢弃这些编辑。",
      cancel: "取消",
      quit: "不保存并退出",
      titleWindows: "要在有未保存的更改时退出吗？",
      messageWindows: "以下文件有未保存的编辑：{{names}}。退出将丢弃这些编辑。",
      messageNoNamesWindows: "有未保存的编辑。退出将丢弃这些编辑。",
      quitWindows: "不保存并退出",
      restartTitle: "有未保存的编辑，仍要重新启动吗？",
      restartMessage:
        "Mokun 将重新启动以安装更新。以下文件有未保存的编辑：{{names}}。重新启动将丢弃这些编辑。",
      restartMessageNoNames: "Mokun 将重新启动以安装更新。有未保存的编辑。重新启动将丢弃这些编辑。"
    },
    quickOpen: {
      title: "转到文件",
      search: "转到文件…（追加 :行号 可直接跳转）",
      line: "第 {{line}} 行",
      results: "匹配的文件",
      recent: "最近打开",
      unavailable: "文件搜索不可用。",
      noMatch: "没有匹配的文件。",
      hint: "输入以按名称或路径搜索文件。"
    }
  },
  ja: {
    hide: "エディタを隠す",
    label: "エディタ",
    empty: "開いているファイルはありません",
    emptyHint:
      "エクスプローラからファイルを開くか、{{shortcut}} を押してファイルに移動してください。",
    goToFile: "ファイルへ移動…",
    actions: {
      label: "エディタの操作",
      save: "保存",
      reload: "ディスクから再読み込み",
      find: "検索…",
      findReplace: "検索と置換…",
      gotoLine: "行へ移動…",
      toggleComment: "行コメントの切り替え",
      wordWrap: "ワードラップ",
      closeAll: "すべてのタブを閉じる",
      reloadTitle: "保存していない変更を破棄しますか？",
      reloadMessage:
        "{{name}} に未保存の変更があります。再読み込みすると、ディスク上のファイルに置き換えられます。"
    },
    image: "画像",
    plainText: "プレーンテキスト",
    placeholder: {
      opening: "開いています…",
      tooLarge: "このファイルは大きすぎるため、エディタで開けません",
      tooLargeDetail: "エディタで開けるテキストファイルは 4 MB までです。",
      tooLargeDetailSized: "{{size}}：エディタで開けるテキストファイルは 4 MB までです。",
      binary: "このファイルはバイナリのため表示されません",
      openFailed: "{{name}} を開けませんでした",
      openExternal: "外部アプリで開く"
    },
    preview: {
      markdown: "Markdown プレビュー",
      image: "画像プレビュー",
      imageFailed: "この画像をデコードできませんでした。",
      svgFallback: "SVG"
    },
    breadcrumb: {
      label: "ファイルパス",
      reveal: "{{folder}} をエクスプローラに表示"
    },
    view: {
      label: "プレビューモード",
      code: "コード",
      split: "分割",
      preview: "プレビュー"
    },
    status: {
      label: "エディタの状態",
      save: "保存",
      goToLine: "行に移動（{{shortcut}}）",
      wordWrap: "ワードラップの切り替え",
      tabSize: "タブのサイズ：{{size}}",
      spaces: "スペース：{{size}}",
      cursor: "行 {{line}}、列 {{column}}",
      cursorSelected: "行 {{line}}、列 {{column}}（{{selected}} 文字を選択）",
      cursorSelections_other: "行 {{line}}、列 {{column}}（{{count}} 個の選択範囲）",
      cursorSelectionsSelected_other:
        "行 {{line}}、列 {{column}}（{{count}} 個の選択範囲、{{selected}} 文字を選択）",
      saving: "保存中…",
      saved: "保存済み",
      unsaved: "未保存の変更",
      unsavedBadge: "未保存",
      saveFailed: "保存に失敗しました"
    },
    tabs: {
      label: "開いているエディタ",
      tabUnsaved: "{{path}}（未保存）",
      tabPreview: "{{path}}（プレビュー）",
      tabUnsavedPreview: "{{path}}（未保存）（プレビュー）",
      previewTitle: "{{path}}：プレビュー（ダブルクリックで開いたままにします）",
      close: "{{name}} を閉じる",
      closeUnsaved: "閉じる（未保存の変更あり）",
      closeShortcut: "閉じる（{{shortcut}}）",
      menu: "{{path}} のタブ操作"
    },
    tabMenu: {
      close: "閉じる",
      closeOthers: "その他を閉じる",
      closeRight: "右側を閉じる",
      closeSaved: "保存済みを閉じる",
      closeAll: "すべて閉じる",
      copyPath: "パスをコピー",
      copyRelativePath: "相対パスをコピー",
      keepOpen: "開いたままにする",
      reveal: "ファイル一覧に表示"
    },
    banner: {
      conflict:
        "開いた後にディスク上で変更されました。ディスク上のバージョンを再読み込みするか、自分のバージョンで上書きしてください。",
      changed:
        "ディスク上で変更されました。新しいバージョンを再読み込みするか、未保存の編集を保持してください。",
      deleted:
        "ディスクから削除されました。エディタはこの内容を保持しています。保存するとファイルが再作成されます。",
      overwrite: "上書き",
      keepMine: "自分の変更を保持",
      dismiss: "閉じる"
    },
    closeDialog: {
      titleOne: "{{name}} に加えた変更を保存しますか？",
      titleMany_other: "{{count}} 個のファイルの変更を保存しますか？",
      message: "保存しないと、変更内容は失われます。",
      cancel: "キャンセル",
      dontSave: "保存しない",
      save: "保存"
    },
    quitDialog: {
      workingTitle: "Mokun はまだ作業中です",
      working: "終了すると実行中のタスクが停止します。",
      workingWindows: "終了すると実行中のタスクが停止します。",
      workingRestart: "再起動すると実行中のタスクが停止します。",
      runs: {
        title: "まだ実行中のものがあります",
        stops: "終了すると次のものが停止します：",
        stopsWindows: "終了すると次のものが停止します：",
        stopsRestart: "再起動すると次のものが停止します：",
        untitled: "無題のチャット",
        chat: "チャット：{{name}}",
        command: "コマンド：{{name}}",
        terminal: "ターミナル：{{name}}",
        download: "ダウンロード：{{name}}"
      },
      title: "未保存の変更があるまま終了しますか？",
      message: "次のファイルに未保存の編集があります：{{names}}。終了すると破棄されます。",
      messageNoNames: "未保存の編集があります。終了すると破棄されます。",
      cancel: "キャンセル",
      quit: "保存せずに終了",
      titleWindows: "未保存の変更があるまま終了しますか？",
      messageWindows: "次のファイルに未保存の編集があります：{{names}}。終了すると破棄されます。",
      messageNoNamesWindows: "未保存の編集があります。終了すると破棄されます。",
      quitWindows: "保存せずに終了",
      restartTitle: "未保存の編集がありますが再起動しますか？",
      restartMessage:
        "アップデートをインストールするために Mokun を再起動します。次のファイルに未保存の編集があります：{{names}}。再起動すると破棄されます。",
      restartMessageNoNames:
        "アップデートをインストールするために Mokun を再起動します。未保存の編集があります。再起動すると破棄されます。"
    },
    quickOpen: {
      title: "ファイルに移動",
      search: "ファイルへ移動…（:行番号 を付けるとジャンプ）",
      line: "{{line}} 行目",
      results: "一致するファイル",
      recent: "最近開いたファイル",
      unavailable: "ファイル検索は利用できません。",
      noMatch: "一致するファイルはありません。",
      hint: "入力して、名前またはパスでファイルを検索します。"
    }
  }
};
