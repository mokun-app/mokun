import type { SectionCatalogs } from "../section.js";

const en = {
  forkFilesLeftOut: "The message’s files stay in the old chat. Attach them again if you need them.",
  errors: {
    renameUnsaved: "Could not rename chat — save a message in this chat first, then try again.",
    rename: "Could not rename chat — {{reason}}",
    create: "Could not create chat — {{reason}}",
    delete: "Could not delete chat — {{reason}}",
    update: "Could not update chat — {{reason}}"
  },
  date: {
    today: "Today",
    yesterday: "Yesterday"
  },
  group: {
    pinned: "Pinned",
    today: "Today",
    yesterday: "Yesterday",
    previous7: "Previous 7 days",
    older: "Older"
  },
  archive: {
    archivedTitleToast: "“{{title}}” archived",
    undo: "Undo"
  },
  row: {
    untitled: "Untitled chat",
    titleLabel: "Session title",
    renamePlaceholder: "Rename…",
    saveTitle: "Save title",
    label: "{{title}}, {{date}}",
    pinned: "Pinned",
    status: {
      running: "Generating response",
      needsApproval: "Needs approval",
      needsInput: "Needs your answer",
      done: "Finished",
      error: "Last run failed"
    }
  },
  worktree: {
    branchName: "Branch name (optional)",
    createdWithout: "Chat created without a worktree — {{error}}",
    discard: "Discard worktree",
    runningFirst: "Stop the running turn first.",
    confirmTitle: "Discard this chat's worktree?",
    confirmMessage:
      "Its folder is removed and its dev servers stop. The chat stays and continues in the project folder, so further edits land there. If work would be lost, Mokun asks once more.",
    alsoDeleteBranch: "Also delete the branch {{branch}}",
    dirtyTitle: "Discard uncommitted changes?",
    dirtyMessage_one: "{{count}} uncommitted file in this worktree will be lost.",
    dirtyMessage_other: "{{count}} uncommitted files in this worktree will be lost.",
    dirtyButton: "Discard anyway",
    unmergedTitle: "Delete the unmerged branch?",
    unmergedMessage_one:
      "{{count}} commit on this branch is not in the project folder's branch. Deleting the branch loses it.",
    unmergedMessage_other:
      "{{count}} commits on this branch are not in the project folder's branch. Deleting the branch loses them.",
    unmergedButton: "Delete branch anyway",
    failed: "Could not discard the worktree — {{detail}}",
    branchStayed: "Worktree discarded, but the branch {{branch}} could not be deleted — {{error}}",
    projectFolder: "Project folder",
    newWorktree: "New worktree",
    pickerLabel: "Where this chat works: {{choice}}",
    projectFolderHelp: "Changes your files directly, on {{branch}}",
    projectFolderHelpNoBranch: "Changes your files directly",
    newWorktreeHelp:
      "Starts from your last commit, on a branch of its own. Your files stay as they are",
    newWorktreeHelpDirty_one:
      "Starts from your last commit, on a branch of its own. {{count}} uncommitted file stays in the project folder",
    newWorktreeHelpDirty_other:
      "Starts from your last commit, on a branch of its own. {{count}} uncommitted files stay in the project folder",
    rowLabel: "Works in its own worktree",
    branchTooltip: "Branch {{branch}}",
    menuLabel: "Worktree actions",
    mergeInto: "Merge into {{base}}…",
    mergeUnknown: "Merge…",
    mergeCounts: "{{files}}, {{commits}}",
    fileCount_one: "{{count}} file",
    fileCount_other: "{{count}} files",
    commitCount_one: "{{count}} commit",
    commitCount_other: "{{count}} commits",
    nothingToMerge: "Nothing to merge yet",
    discardMore: "Discard worktree…",
    mergeTitle: "Merge {{branch}} into {{base}}?",
    mergeText_one:
      "{{count}} file goes into your project folder. After that the worktree and its branch are removed, and this chat continues in the project folder.",
    mergeText_other:
      "{{count}} files go into your project folder. After that the worktree and its branch are removed, and this chat continues in the project folder.",
    commitThem_one: "{{count}} file is not committed yet. Commit it as",
    commitThem_other: "{{count}} files are not committed yet. Commit them as",
    mergeConfirm: "Merge",
    commitAndMerge: "Commit and merge",
    mergeFailed: "Could not merge.",
    merged: "Merged into {{base}}",
    mergedKept:
      "Merged into {{base}}. Files which were not committed are still in the worktree, so it stays.",
    conflictFile: "{{file}} was changed on both sides",
    conflictFiles_one: "{{count}} file was changed on both sides",
    conflictFiles_other: "{{count}} files were changed on both sides",
    conflictText:
      "Nothing was merged, and your project folder is unchanged. Mokun can combine both versions in the worktree first. You then see the result before it goes into {{base}}.",
    notNow: "Not now",
    combine: "Combine in the chat",
    combineRequest:
      "Please merge {{base}} into the branch {{branch}} in your worktree. Resolve the conflicts in {{files}} so that what both sides intended is kept, run the tests that cover these files and commit the result.",
    projectChanges:
      "Nothing was merged. The project folder has uncommitted changes in {{files}}. Commit or discard these first."
  }
} as const;

export const sessions: SectionCatalogs<typeof en> = {
  en,
  de: {
    forkFilesLeftOut:
      "Die Dateien der Nachricht bleiben im alten Chat. Hänge sie bei Bedarf neu an.",
    errors: {
      renameUnsaved:
        "Chat konnte nicht umbenannt werden – speichere zuerst eine Nachricht in diesem Chat und versuche es dann erneut.",
      rename: "Chat konnte nicht umbenannt werden – {{reason}}",
      create: "Chat konnte nicht erstellt werden – {{reason}}",
      delete: "Chat konnte nicht gelöscht werden – {{reason}}",
      update: "Chat konnte nicht aktualisiert werden – {{reason}}"
    },
    date: {
      today: "Heute",
      yesterday: "Gestern"
    },
    group: {
      pinned: "Angeheftet",
      today: "Heute",
      yesterday: "Gestern",
      previous7: "Letzte 7 Tage",
      older: "Älter"
    },
    archive: {
      archivedTitleToast: "„{{title}}“ archiviert",
      undo: "Rückgängig"
    },
    row: {
      untitled: "Unbenannter Chat",
      titleLabel: "Chattitel",
      renamePlaceholder: "Umbenennen…",
      saveTitle: "Titel speichern",
      label: "{{title}}, {{date}}",
      pinned: "Angeheftet",
      status: {
        running: "Antwort wird erzeugt",
        needsApproval: "Freigabe nötig",
        needsInput: "Wartet auf deine Antwort",
        done: "Fertig",
        error: "Letzter Lauf fehlgeschlagen"
      }
    },
    worktree: {
      branchName: "Branch-Name (optional)",
      createdWithout: "Chat ohne Worktree erstellt – {{error}}",
      discard: "Worktree verwerfen",
      runningFirst: "Stoppe zuerst den laufenden Durchgang.",
      confirmTitle: "Worktree dieses Chats verwerfen?",
      confirmMessage:
        "Sein Ordner wird entfernt und seine Dev-Server werden beendet. Der Chat bleibt bestehen und arbeitet im Projektordner weiter, weitere Änderungen landen also dort. Ginge dabei Arbeit verloren, fragt Mokun noch einmal nach.",
      alsoDeleteBranch: "Auch den Branch {{branch}} löschen",
      dirtyTitle: "Nicht committete Änderungen verwerfen?",
      dirtyMessage_one: "{{count}} nicht committete Datei in diesem Worktree geht verloren.",
      dirtyMessage_other: "{{count}} nicht committete Dateien in diesem Worktree gehen verloren.",
      dirtyButton: "Trotzdem verwerfen",
      unmergedTitle: "Nicht gemergten Branch löschen?",
      unmergedMessage_one:
        "{{count}} Commit auf diesem Branch ist nicht im Branch des Projektordners. Wird der Branch gelöscht, geht er verloren.",
      unmergedMessage_other:
        "{{count}} Commits auf diesem Branch sind nicht im Branch des Projektordners. Wird der Branch gelöscht, gehen sie verloren.",
      unmergedButton: "Branch trotzdem löschen",
      failed: "Worktree konnte nicht verworfen werden – {{detail}}",
      branchStayed:
        "Worktree verworfen, aber der Branch {{branch}} konnte nicht gelöscht werden – {{error}}",
      projectFolder: "Projektordner",
      newWorktree: "Neuer Worktree",
      pickerLabel: "Wo dieser Chat arbeitet: {{choice}}",
      projectFolderHelp: "Ändert deine Dateien direkt, auf {{branch}}",
      projectFolderHelpNoBranch: "Ändert deine Dateien direkt",
      newWorktreeHelp:
        "Startet vom letzten Commit, auf einem eigenen Branch. Deine Dateien bleiben, wie sie sind",
      newWorktreeHelpDirty_one:
        "Startet vom letzten Commit, auf einem eigenen Branch. {{count}} nicht committete Datei bleibt im Projektordner",
      newWorktreeHelpDirty_other:
        "Startet vom letzten Commit, auf einem eigenen Branch. {{count}} nicht committete Dateien bleiben im Projektordner",
      rowLabel: "Arbeitet in einem eigenen Worktree",
      branchTooltip: "Branch {{branch}}",
      menuLabel: "Worktree-Aktionen",
      mergeInto: "In {{base}} mergen…",
      mergeUnknown: "Mergen…",
      mergeCounts: "{{files}}, {{commits}}",
      fileCount_one: "{{count}} Datei",
      fileCount_other: "{{count}} Dateien",
      commitCount_one: "{{count}} Commit",
      commitCount_other: "{{count}} Commits",
      nothingToMerge: "Noch nichts zu mergen",
      discardMore: "Worktree verwerfen…",
      mergeTitle: "{{branch}} in {{base}} mergen?",
      mergeText_one:
        "{{count}} Datei kommt in deinen Projektordner. Danach werden der Worktree und sein Branch entfernt, und dieser Chat arbeitet im Projektordner weiter.",
      mergeText_other:
        "{{count}} Dateien kommen in deinen Projektordner. Danach werden der Worktree und sein Branch entfernt, und dieser Chat arbeitet im Projektordner weiter.",
      commitThem_one: "{{count}} Datei ist noch nicht committet. Committe sie als",
      commitThem_other: "{{count}} Dateien sind noch nicht committet. Committe sie als",
      mergeConfirm: "Mergen",
      commitAndMerge: "Committen und mergen",
      mergeFailed: "Das Mergen ist fehlgeschlagen.",
      merged: "In {{base}} gemergt",
      mergedKept:
        "In {{base}} gemergt. Nicht committete Dateien liegen noch im Worktree, deshalb bleibt er bestehen.",
      conflictFile: "{{file}} wurde auf beiden Seiten geändert",
      conflictFiles_one: "{{count}} Datei wurde auf beiden Seiten geändert",
      conflictFiles_other: "{{count}} Dateien wurden auf beiden Seiten geändert",
      conflictText:
        "Nichts wurde gemergt, dein Projektordner ist unverändert. Mokun kann zuerst beide Fassungen im Worktree zusammenführen. Du siehst dann das Ergebnis, bevor es in {{base}} kommt.",
      notNow: "Nicht jetzt",
      combine: "Im Chat zusammenführen",
      combineRequest:
        "Bitte merge {{base}} in den Branch {{branch}} in deinem Worktree. Löse die Konflikte in {{files}} so, dass erhalten bleibt, was beide Seiten beabsichtigt haben, führe die Tests aus, die diese Dateien abdecken, und committe das Ergebnis.",
      projectChanges:
        "Nichts wurde gemergt. Im Projektordner gibt es nicht committete Änderungen an {{files}}. Committe oder verwirf sie zuerst."
    }
  },
  es: {
    forkFilesLeftOut:
      "Los archivos del mensaje se quedan en el chat anterior. Vuelve a adjuntarlos si los necesitas.",
    errors: {
      renameUnsaved:
        "No se pudo renombrar el chat: guarda primero un mensaje en este chat y vuelve a intentarlo.",
      rename: "No se pudo renombrar el chat: {{reason}}",
      create: "No se pudo crear el chat: {{reason}}",
      delete: "No se pudo eliminar el chat: {{reason}}",
      update: "No se pudo actualizar el chat: {{reason}}"
    },
    date: {
      today: "Hoy",
      yesterday: "Ayer"
    },
    group: {
      pinned: "Fijados",
      today: "Hoy",
      yesterday: "Ayer",
      previous7: "Últimos 7 días",
      older: "Anteriores"
    },
    archive: {
      archivedTitleToast: "«{{title}}» archivado",
      undo: "Deshacer"
    },
    row: {
      untitled: "Chat sin título",
      titleLabel: "Título del chat",
      renamePlaceholder: "Renombrar…",
      saveTitle: "Guardar título",
      label: "{{title}}, {{date}}",
      pinned: "Fijado",
      status: {
        running: "Generando respuesta",
        needsApproval: "Necesita aprobación",
        needsInput: "Necesita tu respuesta",
        done: "Terminado",
        error: "La última ejecución falló"
      }
    },
    worktree: {
      branchName: "Nombre de la rama (opcional)",
      createdWithout: "Chat creado sin worktree: {{error}}",
      discard: "Descartar worktree",
      runningFirst: "Detén primero el turno en curso.",
      confirmTitle: "¿Descartar el worktree de este chat?",
      confirmMessage:
        "Se elimina su carpeta y se detienen sus servidores de desarrollo. El chat se conserva y continúa en la carpeta del proyecto, así que los cambios posteriores se aplican allí. Si se fuera a perder trabajo, Mokun vuelve a preguntar.",
      alsoDeleteBranch: "Eliminar también la rama {{branch}}",
      dirtyTitle: "¿Descartar los cambios sin commit?",
      dirtyMessage_one: "Se perderá {{count}} archivo sin commit de este worktree.",
      dirtyMessage_many: "Se perderán {{count}} de archivos sin commit de este worktree.",
      dirtyMessage_other: "Se perderán {{count}} archivos sin commit de este worktree.",
      dirtyButton: "Descartar de todos modos",
      unmergedTitle: "¿Eliminar la rama sin fusionar?",
      unmergedMessage_one:
        "{{count}} commit de esta rama no está en la rama de la carpeta del proyecto. Si eliminas la rama, se pierde.",
      unmergedMessage_many:
        "{{count}} de commits de esta rama no están en la rama de la carpeta del proyecto. Si eliminas la rama, se pierden.",
      unmergedMessage_other:
        "{{count}} commits de esta rama no están en la rama de la carpeta del proyecto. Si eliminas la rama, se pierden.",
      unmergedButton: "Eliminar la rama de todos modos",
      failed: "No se pudo descartar el worktree: {{detail}}",
      branchStayed: "Worktree descartado, pero no se pudo eliminar la rama {{branch}}: {{error}}",
      projectFolder: "Carpeta del proyecto",
      newWorktree: "Nuevo worktree",
      pickerLabel: "Dónde trabaja este chat: {{choice}}",
      projectFolderHelp: "Cambia tus archivos directamente, en {{branch}}",
      projectFolderHelpNoBranch: "Cambia tus archivos directamente",
      newWorktreeHelp:
        "Parte de tu último commit, en una rama propia. Tus archivos quedan como están",
      newWorktreeHelpDirty_one:
        "Parte de tu último commit, en una rama propia. {{count}} archivo sin commit se queda en la carpeta del proyecto",
      newWorktreeHelpDirty_many:
        "Parte de tu último commit, en una rama propia. {{count}} de archivos sin commit se quedan en la carpeta del proyecto",
      newWorktreeHelpDirty_other:
        "Parte de tu último commit, en una rama propia. {{count}} archivos sin commit se quedan en la carpeta del proyecto",
      rowLabel: "Trabaja en su propio worktree",
      branchTooltip: "Rama {{branch}}",
      menuLabel: "Acciones del worktree",
      mergeInto: "Fusionar en {{base}}…",
      mergeUnknown: "Fusionar…",
      mergeCounts: "{{files}}, {{commits}}",
      fileCount_one: "{{count}} archivo",
      fileCount_many: "{{count}} de archivos",
      fileCount_other: "{{count}} archivos",
      commitCount_one: "{{count}} commit",
      commitCount_many: "{{count}} de commits",
      commitCount_other: "{{count}} commits",
      nothingToMerge: "Aún no hay nada que fusionar",
      discardMore: "Descartar worktree…",
      mergeTitle: "¿Fusionar {{branch}} en {{base}}?",
      mergeText_one:
        "{{count}} archivo pasa a la carpeta del proyecto. Después se eliminan el worktree y su rama, y este chat continúa en la carpeta del proyecto.",
      mergeText_many:
        "{{count}} de archivos pasan a la carpeta del proyecto. Después se eliminan el worktree y su rama, y este chat continúa en la carpeta del proyecto.",
      mergeText_other:
        "{{count}} archivos pasan a la carpeta del proyecto. Después se eliminan el worktree y su rama, y este chat continúa en la carpeta del proyecto.",
      commitThem_one: "{{count}} archivo aún no tiene commit. Haz el commit como",
      commitThem_many: "{{count}} de archivos aún no tienen commit. Haz el commit como",
      commitThem_other: "{{count}} archivos aún no tienen commit. Haz el commit como",
      mergeConfirm: "Fusionar",
      commitAndMerge: "Hacer commit y fusionar",
      mergeFailed: "No se pudo fusionar.",
      merged: "Fusionado en {{base}}",
      mergedKept:
        "Fusionado en {{base}}. Los archivos sin commit siguen en el worktree, así que se conserva.",
      conflictFile: "{{file}} se cambió en ambos lados",
      conflictFiles_one: "{{count}} archivo se cambió en ambos lados",
      conflictFiles_many: "{{count}} de archivos se cambiaron en ambos lados",
      conflictFiles_other: "{{count}} archivos se cambiaron en ambos lados",
      conflictText:
        "No se ha fusionado nada y la carpeta del proyecto no ha cambiado. Mokun puede combinar primero ambas versiones en el worktree. Así ves el resultado antes de que pase a {{base}}.",
      notNow: "Ahora no",
      combine: "Combinar en el chat",
      combineRequest:
        "Fusiona {{base}} en la rama {{branch}} dentro de tu worktree. Resuelve los conflictos de {{files}} conservando lo que pretendía cada lado, ejecuta las pruebas que cubren esos archivos y haz commit del resultado.",
      projectChanges:
        "No se ha fusionado nada. La carpeta del proyecto tiene cambios sin commit en {{files}}. Haz commit o descártalos primero."
    }
  },
  fr: {
    forkFilesLeftOut:
      "Les fichiers du message restent dans l’ancien chat. Joignez-les à nouveau si besoin.",
    errors: {
      renameUnsaved:
        "Impossible de renommer le chat : enregistrez d’abord un message dans ce chat, puis réessayez.",
      rename: "Impossible de renommer le chat : {{reason}}",
      create: "Impossible de créer le chat : {{reason}}",
      delete: "Impossible de supprimer le chat : {{reason}}",
      update: "Impossible de mettre à jour le chat : {{reason}}"
    },
    date: {
      today: "Aujourd’hui",
      yesterday: "Hier"
    },
    group: {
      pinned: "Épinglés",
      today: "Aujourd’hui",
      yesterday: "Hier",
      previous7: "7 derniers jours",
      older: "Plus anciens"
    },
    archive: {
      archivedTitleToast: "« {{title}} » archivé",
      undo: "Annuler"
    },
    row: {
      untitled: "Chat sans titre",
      titleLabel: "Titre du chat",
      renamePlaceholder: "Renommer…",
      saveTitle: "Enregistrer le titre",
      label: "{{title}}, {{date}}",
      pinned: "Épinglé",
      status: {
        running: "Génération de la réponse",
        needsApproval: "Approbation requise",
        needsInput: "Attend votre réponse",
        done: "Terminé",
        error: "La dernière exécution a échoué"
      }
    },
    worktree: {
      branchName: "Nom de la branche (facultatif)",
      createdWithout: "Chat créé sans worktree : {{error}}",
      discard: "Abandonner le worktree",
      runningFirst: "Arrêtez d’abord le tour en cours.",
      confirmTitle: "Abandonner le worktree de ce chat ?",
      confirmMessage:
        "Son dossier est supprimé et ses serveurs de développement s’arrêtent. Le chat est conservé et se poursuit dans le dossier du projet : les modifications suivantes y seront donc appliquées. Si du travail devait être perdu, Mokun vous le demande encore une fois.",
      alsoDeleteBranch: "Supprimer aussi la branche {{branch}}",
      dirtyTitle: "Abandonner les modifications sans commit ?",
      dirtyMessage_one: "{{count}} fichier sans commit de ce worktree sera perdu.",
      dirtyMessage_many: "{{count}} de fichiers sans commit de ce worktree seront perdus.",
      dirtyMessage_other: "{{count}} fichiers sans commit de ce worktree seront perdus.",
      dirtyButton: "Abandonner quand même",
      unmergedTitle: "Supprimer la branche non fusionnée ?",
      unmergedMessage_one:
        "{{count}} commit de cette branche n’est pas dans la branche du dossier du projet. Supprimer la branche le perdra.",
      unmergedMessage_many:
        "{{count}} de commits de cette branche ne sont pas dans la branche du dossier du projet. Supprimer la branche les perdra.",
      unmergedMessage_other:
        "{{count}} commits de cette branche ne sont pas dans la branche du dossier du projet. Supprimer la branche les perdra.",
      unmergedButton: "Supprimer la branche quand même",
      failed: "Impossible d’abandonner le worktree : {{detail}}",
      branchStayed:
        "Worktree abandonné, mais la branche {{branch}} n’a pas pu être supprimée : {{error}}",
      projectFolder: "Dossier du projet",
      newWorktree: "Nouveau worktree",
      pickerLabel: "Où travaille ce chat : {{choice}}",
      projectFolderHelp: "Modifie vos fichiers directement, sur {{branch}}",
      projectFolderHelpNoBranch: "Modifie vos fichiers directement",
      newWorktreeHelp:
        "Part de votre dernier commit, sur une branche à part. Vos fichiers restent tels quels",
      newWorktreeHelpDirty_one:
        "Part de votre dernier commit, sur une branche à part. {{count}} fichier sans commit reste dans le dossier du projet",
      newWorktreeHelpDirty_many:
        "Part de votre dernier commit, sur une branche à part. {{count}} de fichiers sans commit restent dans le dossier du projet",
      newWorktreeHelpDirty_other:
        "Part de votre dernier commit, sur une branche à part. {{count}} fichiers sans commit restent dans le dossier du projet",
      rowLabel: "Travaille dans son propre worktree",
      branchTooltip: "Branche {{branch}}",
      menuLabel: "Actions du worktree",
      mergeInto: "Fusionner dans {{base}}…",
      mergeUnknown: "Fusionner…",
      mergeCounts: "{{files}}, {{commits}}",
      fileCount_one: "{{count}} fichier",
      fileCount_many: "{{count}} de fichiers",
      fileCount_other: "{{count}} fichiers",
      commitCount_one: "{{count}} commit",
      commitCount_many: "{{count}} de commits",
      commitCount_other: "{{count}} commits",
      nothingToMerge: "Rien à fusionner pour l’instant",
      discardMore: "Abandonner le worktree…",
      mergeTitle: "Fusionner {{branch}} dans {{base}} ?",
      mergeText_one:
        "{{count}} fichier passe dans le dossier du projet. Ensuite, le worktree et sa branche sont supprimés, et ce chat se poursuit dans le dossier du projet.",
      mergeText_many:
        "{{count}} de fichiers passent dans le dossier du projet. Ensuite, le worktree et sa branche sont supprimés, et ce chat se poursuit dans le dossier du projet.",
      mergeText_other:
        "{{count}} fichiers passent dans le dossier du projet. Ensuite, le worktree et sa branche sont supprimés, et ce chat se poursuit dans le dossier du projet.",
      commitThem_one: "{{count}} fichier n’est pas encore dans un commit. Message du commit",
      commitThem_many: "{{count}} de fichiers ne sont pas encore dans un commit. Message du commit",
      commitThem_other: "{{count}} fichiers ne sont pas encore dans un commit. Message du commit",
      mergeConfirm: "Fusionner",
      commitAndMerge: "Faire le commit et fusionner",
      mergeFailed: "La fusion a échoué.",
      merged: "Fusionné dans {{base}}",
      mergedKept:
        "Fusionné dans {{base}}. Les fichiers sans commit sont toujours dans le worktree, qui est donc conservé.",
      conflictFile: "{{file}} a été modifié des deux côtés",
      conflictFiles_one: "{{count}} fichier a été modifié des deux côtés",
      conflictFiles_many: "{{count}} de fichiers ont été modifiés des deux côtés",
      conflictFiles_other: "{{count}} fichiers ont été modifiés des deux côtés",
      conflictText:
        "Rien n’a été fusionné et le dossier du projet est inchangé. Mokun peut d’abord combiner les deux versions dans le worktree. Vous voyez alors le résultat avant qu’il n’arrive dans {{base}}.",
      notNow: "Plus tard",
      combine: "Combiner dans le chat",
      combineRequest:
        "Fusionnez {{base}} dans la branche {{branch}} de votre worktree. Résolvez les conflits dans {{files}} en conservant ce que chaque côté voulait faire, lancez les tests qui couvrent ces fichiers et faites un commit du résultat.",
      projectChanges:
        "Rien n’a été fusionné. Le dossier du projet contient des modifications sans commit dans {{files}}. Faites un commit ou abandonnez-les d’abord."
    }
  },
  "zh-Hans": {
    forkFilesLeftOut: "该消息的文件仍留在原聊天中。如有需要，请重新附加。",
    errors: {
      renameUnsaved: "无法重命名聊天——请先在此聊天中保存一条消息，然后重试。",
      rename: "无法重命名聊天——{{reason}}",
      create: "无法创建聊天——{{reason}}",
      delete: "无法删除聊天——{{reason}}",
      update: "无法更新聊天——{{reason}}"
    },
    date: {
      today: "今天",
      yesterday: "昨天"
    },
    group: {
      pinned: "已置顶",
      today: "今天",
      yesterday: "昨天",
      previous7: "过去 7 天",
      older: "更早"
    },
    archive: {
      archivedTitleToast: "“{{title}}”已归档",
      undo: "撤销"
    },
    row: {
      untitled: "未命名聊天",
      titleLabel: "聊天标题",
      renamePlaceholder: "重命名…",
      saveTitle: "保存标题",
      label: "{{title}}，{{date}}",
      pinned: "已置顶",
      status: {
        running: "正在生成回复",
        needsApproval: "需要批准",
        needsInput: "需要你的回答",
        done: "已完成",
        error: "上次运行失败"
      }
    },
    worktree: {
      branchName: "分支名称（可选）",
      createdWithout: "已创建聊天，但未使用工作树：{{error}}",
      discard: "放弃工作树",
      runningFirst: "请先停止当前正在进行的回复。",
      confirmTitle: "放弃此聊天的工作树？",
      confirmMessage:
        "它的文件夹会被移除，开发服务器也会停止。聊天会保留并在项目文件夹中继续，所以之后的修改会落在那里。如果会丢失工作内容，Mokun 会再问一次。",
      alsoDeleteBranch: "同时删除分支 {{branch}}",
      dirtyTitle: "放弃未提交的更改？",
      dirtyMessage_other: "此工作树中有 {{count}} 个未提交的文件将会丢失。",
      dirtyButton: "仍然放弃",
      unmergedTitle: "删除未合并的分支？",
      unmergedMessage_other:
        "此分支上有 {{count}} 个提交不在项目文件夹的分支中，删除该分支会丢失它们。",
      unmergedButton: "仍然删除分支",
      failed: "无法放弃工作树：{{detail}}",
      branchStayed: "已放弃工作树，但无法删除分支 {{branch}}：{{error}}",
      projectFolder: "项目文件夹",
      newWorktree: "新工作树",
      pickerLabel: "此聊天的工作位置：{{choice}}",
      projectFolderHelp: "直接修改你的文件，位于 {{branch}}",
      projectFolderHelpNoBranch: "直接修改你的文件",
      newWorktreeHelp: "从你的最后一次提交开始，在单独的分支上工作。你的文件保持原样",
      newWorktreeHelpDirty_other:
        "从你的最后一次提交开始，在单独的分支上工作。{{count}} 个未提交的文件会留在项目文件夹中",
      rowLabel: "在自己的工作树中工作",
      branchTooltip: "分支 {{branch}}",
      menuLabel: "工作树操作",
      mergeInto: "合并到 {{base}}…",
      mergeUnknown: "合并…",
      mergeCounts: "{{files}}，{{commits}}",
      fileCount_other: "{{count}} 个文件",
      commitCount_other: "{{count}} 个提交",
      nothingToMerge: "暂无可合并的内容",
      discardMore: "放弃工作树…",
      mergeTitle: "将 {{branch}} 合并到 {{base}}？",
      mergeText_other:
        "{{count}} 个文件将进入你的项目文件夹。之后工作树及其分支会被移除，此聊天在项目文件夹中继续。",
      commitThem_other: "还有 {{count}} 个文件未提交。提交信息",
      mergeConfirm: "合并",
      commitAndMerge: "提交并合并",
      mergeFailed: "合并失败。",
      merged: "已合并到 {{base}}",
      mergedKept: "已合并到 {{base}}。未提交的文件仍在工作树中，因此工作树会保留。",
      conflictFile: "{{file}} 在两边都被修改过",
      conflictFiles_other: "{{count}} 个文件在两边都被修改过",
      conflictText:
        "没有合并任何内容，你的项目文件夹保持不变。Mokun 可以先在工作树中整合两个版本。你会先看到结果，然后它才进入 {{base}}。",
      notNow: "以后再说",
      combine: "在聊天中整合",
      combineRequest:
        "请在你的工作树中将 {{base}} 合并到分支 {{branch}}。解决 {{files}} 中的冲突，保留两边的意图，运行覆盖这些文件的测试，并提交结果。",
      projectChanges:
        "没有合并任何内容。项目文件夹中的 {{files}} 有未提交的更改。请先提交或放弃这些更改。"
    }
  },
  ja: {
    forkFilesLeftOut:
      "メッセージのファイルは元のチャットに残ります。必要な場合はもう一度添付してください。",
    errors: {
      renameUnsaved:
        "チャットの名前を変更できませんでした。まずこのチャットでメッセージを保存してから、もう一度お試しください。",
      rename: "チャットの名前を変更できませんでした：{{reason}}",
      create: "チャットを作成できませんでした：{{reason}}",
      delete: "チャットを削除できませんでした：{{reason}}",
      update: "チャットを更新できませんでした：{{reason}}"
    },
    date: {
      today: "今日",
      yesterday: "昨日"
    },
    group: {
      pinned: "ピン留め",
      today: "今日",
      yesterday: "昨日",
      previous7: "過去 7 日間",
      older: "それ以前"
    },
    archive: {
      archivedTitleToast: "「{{title}}」をアーカイブしました",
      undo: "元に戻す"
    },
    row: {
      untitled: "名称未設定のチャット",
      titleLabel: "チャットのタイトル",
      renamePlaceholder: "名前を変更…",
      saveTitle: "タイトルを保存",
      label: "{{title}}、{{date}}",
      pinned: "ピン留め済み",
      status: {
        running: "応答を生成中",
        needsApproval: "承認が必要",
        needsInput: "回答が必要",
        done: "完了",
        error: "前回の実行に失敗"
      }
    },
    worktree: {
      branchName: "ブランチ名（任意）",
      createdWithout: "ワークツリーなしでチャットを作成しました：{{error}}",
      discard: "ワークツリーを破棄",
      runningFirst: "先に実行中のターンを停止してください。",
      confirmTitle: "このチャットのワークツリーを破棄しますか？",
      confirmMessage:
        "フォルダは削除され、開発サーバは停止します。チャットは残り、プロジェクトのフォルダで続行されるため、以降の編集はそちらに反映されます。作業が失われる場合は、Mokun がもう一度確認します。",
      alsoDeleteBranch: "ブランチ {{branch}} も削除",
      dirtyTitle: "コミットされていない変更を破棄しますか？",
      dirtyMessage_other:
        "このワークツリー内のコミットされていないファイル {{count}} 件が失われます。",
      dirtyButton: "それでも破棄",
      unmergedTitle: "マージされていないブランチを削除しますか？",
      unmergedMessage_other:
        "このブランチの {{count}} 件のコミットは、プロジェクトのフォルダのブランチに含まれていません。ブランチを削除すると失われます。",
      unmergedButton: "それでもブランチを削除",
      failed: "ワークツリーを破棄できませんでした：{{detail}}",
      branchStayed:
        "ワークツリーを破棄しましたが、ブランチ {{branch}} を削除できませんでした：{{error}}",
      projectFolder: "プロジェクトフォルダ",
      newWorktree: "新しいワークツリー",
      pickerLabel: "このチャットの作業場所：{{choice}}",
      projectFolderHelp: "{{branch}} 上でファイルを直接変更します",
      projectFolderHelpNoBranch: "ファイルを直接変更します",
      newWorktreeHelp: "最後のコミットから専用のブランチで始めます。ファイルはそのまま残ります",
      newWorktreeHelpDirty_other:
        "最後のコミットから専用のブランチで始めます。コミットされていないファイル {{count}} 件はプロジェクトフォルダに残ります",
      rowLabel: "専用のワークツリーで作業中",
      branchTooltip: "ブランチ {{branch}}",
      menuLabel: "ワークツリーの操作",
      mergeInto: "{{base}} にマージ…",
      mergeUnknown: "マージ…",
      mergeCounts: "{{files}}、{{commits}}",
      fileCount_other: "{{count}} 件のファイル",
      commitCount_other: "{{count}} 件のコミット",
      nothingToMerge: "まだマージするものはありません",
      discardMore: "ワークツリーを破棄…",
      mergeTitle: "{{branch}} を {{base}} にマージしますか？",
      mergeText_other:
        "{{count}} 件のファイルがプロジェクトフォルダに反映されます。その後ワークツリーとそのブランチは削除され、このチャットはプロジェクトフォルダで続行されます。",
      commitThem_other:
        "{{count}} 件のファイルがまだコミットされていません。次のメッセージでコミットします",
      mergeConfirm: "マージ",
      commitAndMerge: "コミットしてマージ",
      mergeFailed: "マージできませんでした。",
      merged: "{{base}} にマージしました",
      mergedKept:
        "{{base}} にマージしました。コミットされていないファイルがワークツリーに残っているため、ワークツリーは削除されません。",
      conflictFile: "{{file}} は両方で変更されています",
      conflictFiles_other: "{{count}} 件のファイルが両方で変更されています",
      conflictText:
        "何もマージされておらず、プロジェクトフォルダは変わっていません。Mokun は先にワークツリー内で両方の内容をまとめることができます。{{base}} に反映される前に結果を確認できます。",
      notNow: "後で",
      combine: "チャットでまとめる",
      combineRequest:
        "ワークツリー内で {{base}} をブランチ {{branch}} にマージしてください。{{files}} の競合は両方の意図が残るように解決し、それらのファイルを対象とするテストを実行して、結果をコミットしてください。",
      projectChanges:
        "何もマージされていません。プロジェクトフォルダの {{files}} にコミットされていない変更があります。先にコミットするか破棄してください。"
    }
  }
};
