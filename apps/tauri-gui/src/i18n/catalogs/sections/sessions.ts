import type { SectionCatalogs } from "../section.js";

const en = {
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
    newChat: "New chat in a worktree",
    newChatTip: "New chat in its own git worktree",
    newChatHelp:
      "The chat works in a separate git worktree on a new branch, so its edits stay out of your checkout.",
    branchName: "Branch name (optional)",
    create: "Create",
    createdWithout: "Chat created without a worktree — {{error}}",
    discard: "Discard worktree",
    runningFirst: "Stop the running turn first.",
    confirmTitle: "Discard this chat's worktree?",
    confirmMessage:
      "Its folder is removed and its dev servers stop. The chat stays and continues in the project folder, so further edits land there.",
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
    branchStayed: "Worktree discarded, but the branch {{branch}} could not be deleted — {{error}}"
  }
} as const;

export const sessions: SectionCatalogs<typeof en> = {
  en,
  de: {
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
      titleLabel: "Sitzungstitel",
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
      newChat: "Neuer Chat in einem Worktree",
      newChatTip: "Neuer Chat in eigenem Git-Worktree",
      newChatHelp:
        "Der Chat arbeitet in einem separaten Git-Worktree auf einem neuen Branch, damit seine Änderungen nicht in deinem Checkout landen.",
      branchName: "Branch-Name (optional)",
      create: "Erstellen",
      createdWithout: "Chat ohne Worktree erstellt – {{error}}",
      discard: "Worktree verwerfen",
      runningFirst: "Stoppe zuerst den laufenden Durchgang.",
      confirmTitle: "Worktree dieses Chats verwerfen?",
      confirmMessage:
        "Sein Ordner wird entfernt und seine Dev-Server werden beendet. Der Chat bleibt bestehen und arbeitet im Projektordner weiter, weitere Änderungen landen also dort.",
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
        "Worktree verworfen, aber der Branch {{branch}} konnte nicht gelöscht werden – {{error}}"
    }
  },
  es: {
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
      newChat: "Nuevo chat en un worktree",
      newChatTip: "Nuevo chat en su propio worktree de Git",
      newChatHelp:
        "El chat trabaja en un worktree de Git independiente en una rama nueva, así que sus cambios no tocan tu checkout.",
      branchName: "Nombre de la rama (opcional)",
      create: "Crear",
      createdWithout: "Chat creado sin worktree: {{error}}",
      discard: "Descartar worktree",
      runningFirst: "Detén primero el turno en curso.",
      confirmTitle: "¿Descartar el worktree de este chat?",
      confirmMessage:
        "Se elimina su carpeta y se detienen sus servidores de desarrollo. El chat se conserva y continúa en la carpeta del proyecto, así que los cambios posteriores se aplican allí.",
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
      branchStayed: "Worktree descartado, pero no se pudo eliminar la rama {{branch}}: {{error}}"
    }
  },
  fr: {
    errors: {
      renameUnsaved:
        "Impossible de renommer le chat — enregistrez d’abord un message dans ce chat, puis réessayez.",
      rename: "Impossible de renommer le chat — {{reason}}",
      create: "Impossible de créer le chat — {{reason}}",
      delete: "Impossible de supprimer le chat — {{reason}}",
      update: "Impossible de mettre à jour le chat — {{reason}}"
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
      newChat: "Nouveau chat dans un worktree",
      newChatTip: "Nouveau chat dans son propre worktree Git",
      newChatHelp:
        "Le chat travaille dans un worktree Git séparé sur une nouvelle branche : ses modifications restent hors de votre checkout.",
      branchName: "Nom de la branche (facultatif)",
      create: "Créer",
      createdWithout: "Chat créé sans worktree — {{error}}",
      discard: "Abandonner le worktree",
      runningFirst: "Arrêtez d’abord le tour en cours.",
      confirmTitle: "Abandonner le worktree de ce chat ?",
      confirmMessage:
        "Son dossier est supprimé et ses serveurs de développement s’arrêtent. Le chat est conservé et se poursuit dans le dossier du projet : les modifications suivantes y seront donc appliquées.",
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
      failed: "Impossible d’abandonner le worktree — {{detail}}",
      branchStayed:
        "Worktree abandonné, mais la branche {{branch}} n’a pas pu être supprimée — {{error}}"
    }
  },
  "zh-Hans": {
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
      newChat: "在工作树中新建聊天",
      newChatTip: "在独立的 Git 工作树中新建聊天",
      newChatHelp: "此聊天在新分支上的独立 Git 工作树中工作，因此它的修改不会进入你的检出目录。",
      branchName: "分支名称（可选）",
      create: "创建",
      createdWithout: "已创建聊天，但未使用工作树：{{error}}",
      discard: "放弃工作树",
      runningFirst: "请先停止正在运行的本轮。",
      confirmTitle: "放弃此聊天的工作树？",
      confirmMessage:
        "它的文件夹会被移除，开发服务器也会停止。聊天会保留并在项目文件夹中继续，所以之后的修改会落在那里。",
      alsoDeleteBranch: "同时删除分支 {{branch}}",
      dirtyTitle: "放弃未提交的更改？",
      dirtyMessage_other: "此工作树中有 {{count}} 个未提交的文件将会丢失。",
      dirtyButton: "仍然放弃",
      unmergedTitle: "删除未合并的分支？",
      unmergedMessage_other:
        "此分支上有 {{count}} 个提交不在项目文件夹的分支中，删除该分支会丢失它们。",
      unmergedButton: "仍然删除分支",
      failed: "无法放弃工作树：{{detail}}",
      branchStayed: "已放弃工作树，但无法删除分支 {{branch}}：{{error}}"
    }
  },
  ja: {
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
      titleLabel: "セッションのタイトル",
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
      newChat: "ワークツリーで新規チャット",
      newChatTip: "専用の Git ワークツリーで新規チャット",
      newChatHelp:
        "このチャットは新しいブランチ上の別の Git ワークツリーで作業するため、編集内容が手元のチェックアウトに影響しません。",
      branchName: "ブランチ名（任意）",
      create: "作成",
      createdWithout: "ワークツリーなしでチャットを作成しました：{{error}}",
      discard: "ワークツリーを破棄",
      runningFirst: "先に実行中のターンを停止してください。",
      confirmTitle: "このチャットのワークツリーを破棄しますか？",
      confirmMessage:
        "フォルダは削除され、開発サーバは停止します。チャットは残り、プロジェクトのフォルダで続行されるため、以降の編集はそちらに反映されます。",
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
        "ワークツリーを破棄しましたが、ブランチ {{branch}} を削除できませんでした：{{error}}"
    }
  }
};
