/** Settings › Backup › "Folders from the backup": folder access a restore left off. */

import type { SectionCatalogs } from "../section.js";

const en = {
  title: "Folders from the backup",
  subtitle: "Off until you allow them on {{device}}.",
  allow: "Allow",
  allowAll: "Allow all",
  dontAllow: "Don't allow",
  readOnly: "Read-only",
  readWrite: "Read & write",
  memory: "Memory",
  project: "Project",
  design: "Design",
  chat: "Chat",
  untitledChat: "Untitled chat",
  remembered: "Remembered folders",
  worktree: "Worktree",
  document: "Document",
  permissionRules: "Permission rules",
  folderChanged:
    "Another folder has been set here since. Choose this one again if you still want it.",
  pathMissing: "Not found on {{device}}. Connect the drive or put it back, then try again.",
  notAllowed: "Mokun cannot give access to this place. Choose another folder.",
  ownerGone: "What this belonged to has been deleted. Choose “Don't allow” to remove it.",
  unavailable: "Not possible here. Try again from the Chat tab.",
  failed: "That did not work. Try again."
} as const;

export const restoredGrants: SectionCatalogs<typeof en> = {
  en,
  de: {
    title: "Ordner aus dem Backup",
    subtitle: "Aus, bis du sie auf {{device}} erlaubst.",
    allow: "Erlauben",
    allowAll: "Alle erlauben",
    dontAllow: "Nicht erlauben",
    readOnly: "Schreibgeschützt",
    readWrite: "Lesen & Schreiben",
    memory: "Erinnerungen",
    project: "Projekt",
    design: "Design",
    chat: "Chat",
    untitledChat: "Unbenannter Chat",
    remembered: "Gemerkte Ordner",
    worktree: "Worktree",
    document: "Dokument",
    permissionRules: "Berechtigungsregeln",
    folderChanged:
      "Hier wurde inzwischen ein anderer Ordner festgelegt. Wähle diesen erneut, wenn du ihn noch brauchst.",
    pathMissing:
      "Auf {{device}} nicht gefunden. Schließe das Laufwerk an oder lege den Ordner wieder dorthin und versuche es erneut.",
    notAllowed: "Mokun kann auf diesen Ort keinen Zugriff geben. Wähle einen anderen Ordner.",
    ownerGone:
      "Wozu das gehörte, wurde gelöscht. Wähle „Nicht erlauben“, um den Eintrag zu entfernen.",
    unavailable: "Hier nicht möglich. Versuche es im Chat-Tab erneut.",
    failed: "Das hat nicht geklappt. Versuche es erneut."
  },
  es: {
    title: "Carpetas de la copia de seguridad",
    subtitle: "Desactivadas hasta que las permitas en {{device}}.",
    allow: "Permitir",
    allowAll: "Permitir todo",
    dontAllow: "No permitir",
    readOnly: "Solo lectura",
    readWrite: "Leer y escribir",
    memory: "Memoria",
    project: "Proyecto",
    design: "Diseño",
    chat: "Chat",
    untitledChat: "Chat sin título",
    remembered: "Carpetas recordadas",
    worktree: "Worktree",
    document: "Documento",
    permissionRules: "Reglas de permisos",
    folderChanged:
      "Aquí se eligió otra carpeta desde entonces. Vuelve a elegir esta si aún la quieres.",
    pathMissing:
      "No se encuentra en {{device}}. Conecta el disco o vuelve a colocar la carpeta en su sitio e inténtalo de nuevo.",
    notAllowed: "Mokun no puede dar acceso a este lugar. Elige otra carpeta.",
    ownerGone: "Aquello a lo que pertenecía se eliminó. Elige «No permitir» para quitarlo.",
    unavailable: "Aquí no es posible. Inténtalo de nuevo desde la pestaña Chat.",
    failed: "No funcionó. Inténtalo de nuevo."
  },
  fr: {
    title: "Dossiers de la sauvegarde",
    subtitle: "Désactivés jusqu’à ce que vous les autorisiez sur {{device}}.",
    allow: "Autoriser",
    allowAll: "Tout autoriser",
    dontAllow: "Ne pas autoriser",
    readOnly: "Lecture seule",
    readWrite: "Lecture et écriture",
    memory: "Mémoire",
    project: "Projet",
    design: "Design",
    chat: "Chat",
    untitledChat: "Chat sans titre",
    remembered: "Dossiers mémorisés",
    worktree: "Worktree",
    document: "Document",
    permissionRules: "Règles d’autorisation",
    folderChanged:
      "Un autre dossier a été défini ici entre-temps. Choisissez à nouveau celui-ci si vous le voulez encore.",
    pathMissing:
      "Introuvable sur {{device}}. Branchez le disque ou remettez l’élément en place, puis réessayez.",
    notAllowed: "Mokun ne peut pas donner accès à cet emplacement. Choisissez un autre dossier.",
    ownerGone:
      "L’élément auquel cela appartenait a été supprimé. Choisissez « Ne pas autoriser » pour le retirer.",
    unavailable: "Impossible ici. Réessayez depuis l’onglet Chat.",
    failed: "Cela n’a pas fonctionné. Réessayez."
  },
  ja: {
    title: "バックアップのフォルダ",
    subtitle: "{{device}}で許可するまでオフです。",
    allow: "許可",
    allowAll: "すべて許可",
    dontAllow: "許可しない",
    readOnly: "読み取り専用",
    readWrite: "読み取りと書き込み",
    memory: "メモリ",
    project: "プロジェクト",
    design: "デザイン",
    chat: "チャット",
    untitledChat: "名称未設定のチャット",
    remembered: "覚えたフォルダ",
    worktree: "ワークツリー",
    document: "ドキュメント",
    permissionRules: "権限ルール",
    folderChanged:
      "その後、ここには別のフォルダが設定されました。このフォルダがまだ必要な場合は、もう一度選んでください。",
    pathMissing:
      "{{device}}には見つかりません。ドライブを接続するか元の場所に戻してから、もう一度お試しください。",
    notAllowed: "Mokun はこの場所へのアクセスを許可できません。別のフォルダを選んでください。",
    ownerGone: "これが属していた項目は削除されています。「許可しない」を選ぶと取り除けます。",
    unavailable: "ここではできません。「チャット」タブからもう一度お試しください。",
    failed: "うまくいきませんでした。もう一度お試しください。"
  },
  "zh-Hans": {
    title: "备份中的文件夹",
    subtitle: "在{{device}}上允许之前保持关闭。",
    allow: "允许",
    allowAll: "全部允许",
    dontAllow: "不允许",
    readOnly: "只读",
    readWrite: "读取和写入",
    memory: "记忆",
    project: "项目",
    design: "设计",
    chat: "聊天",
    untitledChat: "未命名聊天",
    remembered: "记住的文件夹",
    worktree: "工作树",
    document: "文档",
    permissionRules: "权限规则",
    folderChanged: "此处之后已设置了其他文件夹。如果仍需要这个文件夹，请重新选择。",
    pathMissing: "在{{device}}上找不到。请连接磁盘或将其放回原处，然后重试。",
    notAllowed: "Mokun 无法授予对此位置的访问权限。请选择其他文件夹。",
    ownerGone: "它所属的条目已删除。选择“不允许”即可移除。",
    unavailable: "无法在此处操作。请在“聊天”标签页中重试。",
    failed: "操作未成功。请重试。"
  }
};
