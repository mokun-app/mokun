import type { SectionCatalogs } from "../section.js";

/** Tray menu, the background notice and the "start at login" row (`domain/tray-menu.ts`). */
const en = {
  quitTitle: "Scheduled automations stop until you open Mokun again",
  quitMessage: "Automations with a schedule or folder trigger only start while Mokun is running.",
  quitKeep: "Keep running",
  agentPending: "{{title}} · due since {{time}}",
  agentDidNotRun: "{{title}} · {{line}}",
  agentCheck: "Check…",
  tooltip: "Mokun",
  tooltipWaiting: "Mokun – waiting for you: {{count}}",
  open: "Open Mokun",
  quit: "Quit Mokun",
  exit: "Exit Mokun",
  waitingHeader: "Waiting for you",
  waitingItem: "{{title}} – open chat",
  waitingRow: "{{title}} – {{label}}",
  agentsHeader: "Automations",
  agentRow: "{{title}} · next {{when}}",
  runNow: "Run now",
  pauseAll: "Pause all automations",
  resumeAll: "Resume all automations",
  agentPaused: "{{title}} · paused",
  agentNeedsTrust: "{{title}} · needs your review",
  waitingInBackground: "This run waits in the background and cannot be answered from here yet.",
  backgroundReason: "Mokun keeps automations running on their schedule while no window is open.",
  noticeTitle: "Mokun is still running",
  noticeBody:
    "Automations keep running in the background. Open Mokun again from your app launcher to bring the window back.",
  settingsTitle: "Background",
  autostartLabel: "Open Mokun at login",
  autostartDetail: "Mokun starts in the background so automations with a schedule can run.",
  statusTray:
    "Closing the window keeps Mokun in the system tray while an automation has a schedule or folder trigger.",
  statusMinimize:
    "No system tray was found on this desktop. Closing the window minimizes it while an automation has a schedule or folder trigger.",
  autostartFailed: "Could not change the login setting: {{message}}",
  autostartDenied: "The system did not allow starting Mokun at login."
} as const;

export const tray: SectionCatalogs<typeof en> = {
  en,
  de: {
    quitTitle: "Geplante Automationen laufen nicht, bis du Mokun wieder öffnest",
    quitMessage: "Automationen mit Zeitplan oder Ordner-Auslöser starten nur, solange Mokun läuft.",
    quitKeep: "Weiterlaufen lassen",
    agentPending: "{{title}} · fällig seit {{time}}",
    agentDidNotRun: "{{title}} · {{line}}",
    agentCheck: "Prüfen…",
    tooltip: "Mokun",
    tooltipWaiting: "Mokun – wartet auf dich: {{count}}",
    open: "Mokun öffnen",
    quit: "Mokun beenden",
    exit: "Mokun beenden",
    waitingHeader: "Wartet auf dich",
    waitingItem: "{{title}} – Chat öffnen",
    waitingRow: "{{title}} – {{label}}",
    agentsHeader: "Automationen",
    agentRow: "{{title}} · nächster Lauf {{when}}",
    runNow: "Jetzt ausführen",
    pauseAll: "Alle Automationen pausieren",
    resumeAll: "Alle Automationen fortsetzen",
    agentPaused: "{{title}} · pausiert",
    agentNeedsTrust: "{{title}} · braucht deine Prüfung",
    waitingInBackground:
      "Dieser Lauf wartet im Hintergrund und kann von hier aus noch nicht beantwortet werden.",
    backgroundReason:
      "Mokun lässt Automationen nach Zeitplan weiterlaufen, solange kein Fenster geöffnet ist.",
    noticeTitle: "Mokun läuft weiter",
    noticeBody:
      "Automationen laufen im Hintergrund weiter. Öffne Mokun erneut über deinen Anwendungsstarter, um das Fenster zurückzuholen.",
    settingsTitle: "Hintergrund",
    autostartLabel: "Mokun beim Anmelden starten",
    autostartDetail: "Mokun startet im Hintergrund, damit Automationen mit Zeitplan laufen können.",
    statusTray:
      "Beim Schließen des Fensters bleibt Mokun in der Systemleiste, solange eine Automation einen Zeitplan oder Ordner-Auslöser hat.",
    statusMinimize:
      "Auf diesem Desktop wurde keine Systemleiste gefunden. Beim Schließen wird das Fenster minimiert, solange eine Automation einen Zeitplan oder Ordner-Auslöser hat.",
    autostartFailed: "Die Anmeldeeinstellung konnte nicht geändert werden: {{message}}",
    autostartDenied: "Das System hat den Start von Mokun beim Anmelden nicht erlaubt."
  },
  es: {
    quitTitle: "Las automatizaciones programadas se detienen hasta que vuelvas a abrir Mokun",
    quitMessage:
      "Las automatizaciones con horario o disparador de carpeta solo se inician mientras Mokun está en ejecución.",
    quitKeep: "Seguir en ejecución",
    agentPending: "{{title}} · pendiente desde {{time}}",
    agentDidNotRun: "{{title}} · {{line}}",
    agentCheck: "Comprobar…",
    tooltip: "Mokun",
    tooltipWaiting: "Mokun – esperándote: {{count}}",
    open: "Abrir Mokun",
    quit: "Salir de Mokun",
    exit: "Salir de Mokun",
    waitingHeader: "Esperando tu respuesta",
    waitingItem: "{{title}} – abrir chat",
    waitingRow: "{{title}} – {{label}}",
    agentsHeader: "Automatizaciones",
    agentRow: "{{title}} · próxima ejecución {{when}}",
    runNow: "Ejecutar ahora",
    pauseAll: "Pausar todas las automatizaciones",
    resumeAll: "Reanudar todas las automatizaciones",
    agentPaused: "{{title}} · en pausa",
    agentNeedsTrust: "{{title}} · necesita tu revisión",
    waitingInBackground:
      "Esta ejecución espera en segundo plano y todavía no se puede responder desde aquí.",
    backgroundReason:
      "Mokun mantiene las automatizaciones en marcha según su horario mientras no haya ninguna ventana abierta.",
    noticeTitle: "Mokun sigue en marcha",
    noticeBody:
      "Las automatizaciones siguen ejecutándose en segundo plano. Abre Mokun de nuevo desde el lanzador de aplicaciones para recuperar la ventana.",
    settingsTitle: "Segundo plano",
    autostartLabel: "Iniciar Mokun al iniciar sesión",
    autostartDetail:
      "Mokun se inicia en segundo plano para que las automatizaciones con horario puedan ejecutarse.",
    statusTray:
      "Al cerrar la ventana, Mokun permanece en la bandeja del sistema mientras una automatización tenga un horario o un desencadenador de carpeta.",
    statusMinimize:
      "No se encontró ninguna bandeja del sistema en este escritorio. Al cerrar la ventana se minimiza mientras una automatización tenga un horario o un desencadenador de carpeta.",
    autostartFailed: "No se pudo cambiar el ajuste de inicio de sesión: {{message}}",
    autostartDenied: "El sistema no permitió iniciar Mokun al iniciar sesión."
  },
  fr: {
    quitTitle: "Les automatisations planifiées s’arrêtent jusqu’à ce que vous rouvriez Mokun",
    quitMessage:
      "Les automatisations avec un horaire ou un déclencheur de dossier ne démarrent que tant que Mokun est en cours d’exécution.",
    quitKeep: "Laisser tourner",
    agentPending: "{{title}} · en attente depuis {{time}}",
    agentDidNotRun: "{{title}} · {{line}}",
    agentCheck: "Vérifier…",
    tooltip: "Mokun",
    tooltipWaiting: "Mokun – vous attend : {{count}}",
    open: "Ouvrir Mokun",
    quit: "Quitter Mokun",
    exit: "Quitter Mokun",
    waitingHeader: "En attente de votre réponse",
    waitingItem: "{{title}} – ouvrir la discussion",
    waitingRow: "{{title}} – {{label}}",
    agentsHeader: "Automatisations",
    agentRow: "{{title}} · prochaine exécution {{when}}",
    runNow: "Exécuter maintenant",
    pauseAll: "Mettre toutes les automatisations en pause",
    resumeAll: "Reprendre toutes les automatisations",
    agentPaused: "{{title}} · en pause",
    agentNeedsTrust: "{{title}} · à vérifier",
    waitingInBackground:
      "Cette exécution attend en arrière-plan et ne peut pas encore recevoir de réponse ici.",
    backgroundReason:
      "Mokun maintient les automatisations en marche selon leur planning tant qu’aucune fenêtre n’est ouverte.",
    noticeTitle: "Mokun tourne toujours",
    noticeBody:
      "Les automatisations continuent en arrière-plan. Rouvrez Mokun depuis votre lanceur d’applications pour retrouver la fenêtre.",
    settingsTitle: "Arrière-plan",
    autostartLabel: "Lancer Mokun à l’ouverture de session",
    autostartDetail:
      "Mokun démarre en arrière-plan pour que les automatisations planifiées puissent s’exécuter.",
    statusTray:
      "Fermer la fenêtre laisse Mokun dans la zone de notification tant qu’une automatisation a un planning ou un déclencheur de dossier.",
    statusMinimize:
      "Aucune zone de notification n’a été trouvée sur ce bureau. Fermer la fenêtre la réduit tant qu’une automatisation a un planning ou un déclencheur de dossier.",
    autostartFailed: "Impossible de modifier le réglage de connexion : {{message}}",
    autostartDenied: "Le système n’a pas autorisé le lancement de Mokun à l’ouverture de session."
  },
  "zh-Hans": {
    quitTitle: "再次打开 Mokun 之前，计划中的自动化不会运行",
    quitMessage: "带有计划或文件夹触发条件的自动化只在 Mokun 运行期间启动。",
    quitKeep: "保持运行",
    agentPending: "{{title}} · 自 {{time}} 起待运行",
    agentDidNotRun: "{{title}} · {{line}}",
    agentCheck: "检查…",
    tooltip: "Mokun",
    tooltipWaiting: "Mokun – 等待你处理：{{count}}",
    open: "打开 Mokun",
    quit: "退出 Mokun",
    exit: "退出 Mokun",
    waitingHeader: "等待你处理",
    waitingItem: "{{title}} – 打开对话",
    waitingRow: "{{title}} – {{label}}",
    agentsHeader: "自动化",
    agentRow: "{{title}} · 下次运行 {{when}}",
    runNow: "立即运行",
    pauseAll: "暂停所有自动化",
    resumeAll: "恢复所有自动化",
    agentPaused: "{{title}} · 已暂停",
    agentNeedsTrust: "{{title}} · 需要你审核",
    waitingInBackground: "此次运行正在后台等待，目前还无法在这里回答。",
    backgroundReason: "没有窗口打开时，Mokun 会让自动化按计划继续运行。",
    noticeTitle: "Mokun 仍在运行",
    noticeBody: "自动化会在后台继续运行。从应用启动器再次打开 Mokun 即可找回窗口。",
    settingsTitle: "后台",
    autostartLabel: "登录时启动 Mokun",
    autostartDetail: "Mokun 在后台启动，以便有计划的自动化可以运行。",
    statusTray: "只要有自动化设置了计划或文件夹触发器，关闭窗口后 Mokun 会保留在系统托盘中。",
    statusMinimize:
      "在此桌面上未找到系统托盘。只要有自动化设置了计划或文件夹触发器，关闭窗口会将其最小化。",
    autostartFailed: "无法更改登录设置：{{message}}",
    autostartDenied: "系统不允许在登录时启动 Mokun。"
  },
  ja: {
    quitTitle: "Mokun を再び開くまで、スケジュールされたオートメーションは停止します",
    quitMessage:
      "スケジュールまたはフォルダのトリガーを持つオートメーションは、Mokun が起動している間だけ開始されます。",
    quitKeep: "実行を続ける",
    agentPending: "{{title}} · {{time}} から実行待ち",
    agentDidNotRun: "{{title}} · {{line}}",
    agentCheck: "確認…",
    tooltip: "Mokun",
    tooltipWaiting: "Mokun – 対応待ち：{{count}}",
    open: "Mokun を開く",
    quit: "Mokun を終了",
    exit: "Mokun を終了",
    waitingHeader: "応答待ち",
    waitingItem: "{{title}} – チャットを開く",
    waitingRow: "{{title}} – {{label}}",
    agentsHeader: "オートメーション",
    agentRow: "{{title}} · 次回 {{when}}",
    runNow: "今すぐ実行",
    pauseAll: "すべてのオートメーションを一時停止",
    resumeAll: "すべてのオートメーションを再開",
    agentPaused: "{{title}} · 一時停止中",
    agentNeedsTrust: "{{title}} · 確認が必要",
    waitingInBackground: "この実行はバックグラウンドで応答待ちです。ここからはまだ応答できません。",
    backgroundReason:
      "ウインドウが開いていない間も、Mokun はスケジュールどおりにオートメーションを動かし続けます。",
    noticeTitle: "Mokun は実行中です",
    noticeBody:
      "オートメーションはバックグラウンドで動き続けます。アプリランチャーから Mokun を開き直すとウインドウが戻ります。",
    settingsTitle: "バックグラウンド",
    autostartLabel: "ログイン時に Mokun を起動",
    autostartDetail:
      "スケジュール付きのオートメーションが動けるよう、Mokun はバックグラウンドで起動します。",
    statusTray:
      "スケジュールまたはフォルダのトリガーを持つオートメーションがある間は、ウインドウを閉じても Mokun はシステムトレイに残ります。",
    statusMinimize:
      "このデスクトップにはシステムトレイが見つかりませんでした。スケジュールまたはフォルダのトリガーを持つオートメーションがある間は、ウインドウを閉じると最小化されます。",
    autostartFailed: "ログイン設定を変更できませんでした：{{message}}",
    autostartDenied: "システムが、ログイン時の Mokun の起動を許可しませんでした。"
  }
};
