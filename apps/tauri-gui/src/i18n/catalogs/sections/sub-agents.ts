import type { SectionCatalogs } from "../section.js";

const en = {
  status: {
    running: "Running",
    completed: "Completed",
    failed: "Failed",
    interrupted: "Interrupted"
  },
  type: {
    explore: "Explore sub-agent (read-only)",
    general: "General sub-agent"
  },
  starting: "Starting…",
  steps_one: "{{count}} step",
  steps_other: "{{count}} steps",
  outcome: {
    running: "Running",
    completed: "Done",
    failed: "Failed",
    interrupted: "Stopped"
  },
  groupRunning: "Running · {{n}}",
  groupDone: "Done · {{n}}",
  back: "All sub-agents",
  task: "Task",
  report: "Report",
  noReport: "No report yet.",
  showMore: "Show more",
  showLess: "Show less",
  open: "Open {{name}} in the Sub-Agents tab",
  cupOverflow: "{{n}} more sub-agents",
  cupsLabel: "Sub-agents"
} as const;

export const subAgents: SectionCatalogs<typeof en> = {
  en,
  de: {
    status: {
      running: "Läuft",
      completed: "Abgeschlossen",
      failed: "Fehlgeschlagen",
      interrupted: "Unterbrochen"
    },
    type: {
      explore: "Erkundungs-Sub-Agent (nur lesend)",
      general: "Allgemeiner Sub-Agent"
    },
    starting: "Wird gestartet…",
    steps_one: "{{count}} Schritt",
    steps_other: "{{count}} Schritte",
    outcome: {
      running: "Läuft",
      completed: "Fertig",
      failed: "Fehlgeschlagen",
      interrupted: "Gestoppt"
    },
    groupRunning: "Läuft · {{n}}",
    groupDone: "Fertig · {{n}}",
    back: "Alle Sub-Agenten",
    task: "Aufgabe",
    report: "Bericht",
    noReport: "Noch kein Bericht.",
    showMore: "Mehr anzeigen",
    showLess: "Weniger anzeigen",
    open: "{{name}} im Bereich „Sub-Agenten“ öffnen",
    cupOverflow: "{{n}} weitere Sub-Agenten",
    cupsLabel: "Sub-Agenten"
  },
  es: {
    status: {
      running: "En ejecución",
      completed: "Completado",
      failed: "Error",
      interrupted: "Interrumpido"
    },
    type: {
      explore: "Subagente de exploración (solo lectura)",
      general: "Subagente general"
    },
    starting: "Iniciando…",
    steps_one: "{{count}} paso",
    steps_many: "{{count}} de pasos",
    steps_other: "{{count}} pasos",
    outcome: {
      running: "En ejecución",
      completed: "Hecho",
      failed: "Error",
      interrupted: "Detenido"
    },
    groupRunning: "En ejecución · {{n}}",
    groupDone: "Hechos · {{n}}",
    back: "Todos los subagentes",
    task: "Tarea",
    report: "Informe",
    noReport: "Aún no hay informe.",
    showMore: "Mostrar más",
    showLess: "Mostrar menos",
    open: "Abrir {{name}} en el panel Subagentes",
    cupOverflow: "{{n}} subagentes más",
    cupsLabel: "Subagentes"
  },
  fr: {
    status: {
      running: "En cours",
      completed: "Terminé",
      failed: "Échec",
      interrupted: "Interrompu"
    },
    type: {
      explore: "Sous-agent d’exploration (lecture seule)",
      general: "Sous-agent généraliste"
    },
    starting: "Démarrage…",
    steps_one: "{{count}} étape",
    steps_many: "{{count}} d’étapes",
    steps_other: "{{count}} étapes",
    outcome: {
      running: "En cours",
      completed: "Terminé",
      failed: "Échec",
      interrupted: "Arrêté"
    },
    groupRunning: "En cours · {{n}}",
    groupDone: "Terminés · {{n}}",
    back: "Tous les sous-agents",
    task: "Tâche",
    report: "Rapport",
    noReport: "Pas encore de rapport.",
    showMore: "Afficher plus",
    showLess: "Afficher moins",
    open: "Ouvrir {{name}} dans le panneau Sous-agents",
    cupOverflow: "{{n}} autres sous-agents",
    cupsLabel: "Sous-agents"
  },
  "zh-Hans": {
    status: {
      running: "正在运行",
      completed: "已完成",
      failed: "失败",
      interrupted: "已中断"
    },
    type: {
      explore: "探索子智能体（只读）",
      general: "通用子智能体"
    },
    starting: "正在启动…",
    steps_other: "{{count}} 个步骤",
    outcome: {
      running: "正在运行",
      completed: "完成",
      failed: "失败",
      interrupted: "已停止"
    },
    groupRunning: "正在运行 · {{n}}",
    groupDone: "已完成 · {{n}}",
    back: "所有子智能体",
    task: "任务",
    report: "报告",
    noReport: "还没有报告。",
    showMore: "显示更多",
    showLess: "显示更少",
    open: "在“子智能体”面板中打开 {{name}}",
    cupOverflow: "另外 {{n}} 个子智能体",
    cupsLabel: "子智能体"
  },
  ja: {
    status: {
      running: "実行中",
      completed: "完了",
      failed: "失敗",
      interrupted: "中断"
    },
    type: {
      explore: "探索サブエージェント（読み取り専用）",
      general: "汎用サブエージェント"
    },
    starting: "起動中…",
    steps_other: "{{count}} ステップ",
    outcome: {
      running: "実行中",
      completed: "完了",
      failed: "失敗",
      interrupted: "停止"
    },
    groupRunning: "実行中 · {{n}}",
    groupDone: "完了 · {{n}}",
    back: "すべてのサブエージェント",
    task: "タスク",
    report: "レポート",
    noReport: "レポートはまだありません。",
    showMore: "さらに表示",
    showLess: "表示を減らす",
    open: "サブエージェントパネルで {{name}} を開く",
    cupOverflow: "ほか {{n}} 件のサブエージェント",
    cupsLabel: "サブエージェント"
  }
};
