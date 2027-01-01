import type { CatalogCopy } from "./catalog-copy-types.js";

export const CATALOG_COPY_ES: CatalogCopy = {
  providers: {
    mokun: "Funciona en este equipo · con llama.cpp",
    lmstudio: "Ejecuta modelos locales con LM Studio",
    ollama: "Ejecuta modelos locales con Ollama",
    llamacpp: "Ejecuta modelos locales con llama-server",
    openrouter: "Accede a más de 200 modelos con una sola API",
    anthropic: "Modelos Claude de Anthropic",
    openai: "GPT-5.6, serie o y más",
    azure: "Despliegues de Azure OpenAI y Microsoft Foundry",
    gemini: "Gemini 3.x Pro y Flash",
    deepseek: "Modelos de razonamiento DeepSeek V4 y R1",
    mistral: "Mistral Large, Codestral y más",
    xai: "Modelos Grok de xAI",
    groq: "Inferencia rápida para modelos de código abierto",
    together: "Modelos de código abierto, rápidos y económicos",
    fireworks: "Inferencia rápida para modelos ajustados",
    edenai: "Una sola clave para modelos de distintos laboratorios, facturada con Eden AI",
    cerebras: "Inferencia ultrarrápida para modelos de pesos abiertos",
    sambanova: "Inferencia rápida para modelos de pesos abiertos",
    deepinfra: "Alojamiento económico para modelos de pesos abiertos",
    novita: "Alojamiento económico para modelos de pesos abiertos",
    nebius: "Modelos de pesos abiertos en Nebius Token Factory",
    moonshot: "Modelos Kimi directamente de su laboratorio",
    zai: "Modelos GLM directamente de su laboratorio",
    dashscope: "Modelos Qwen a través de DashScope",
    minimax: "Modelos MiniMax directamente de su laboratorio",
    opencodego: "Modelos de pesos abiertos para programar en el plan OpenCode Go",
    chatgpt: "Usa tu plan de ChatGPT: inicia sesión sin clave de API",
    custom: "Cualquier endpoint compatible con OpenAI"
  },
  connectors: {
    higgsfield: "Generación de imágenes y video",
    fal: "Modelos de imagen y video",
    recraft: "Generación de imágenes de mapa de bits y vectoriales",
    bfl: "Generación de imágenes y video",
    ideogram: "Generación y edición de imágenes",
    linear: "Incidencias, proyectos y ciclos",
    notion: "Páginas y bases de datos",
    atlassian: "Jira, Confluence y Bitbucket",
    stripe: "Clientes, facturas y pagos",
    square: "Pagos, catálogo y pedidos",
    canva: "Diseños, recursos y kits de marca",
    miro: "Tableros y colaboración",
    clickup: "Tareas, documentos y espacios",
    todoist: "Tareas y proyectos",
    airtable: "Bases, tablas y registros",
    paypal: "Datos de comercio y pagos",
    monday: "Tableros, elementos y actualizaciones",
    intercom: "Conversaciones y contactos",
    webflow: "Elementos del CMS y estructura del sitio",
    wix: "Sitios y datos de negocio",
    dropbox: "Archivos, carpetas y elementos compartidos",
    egnyte: "Archivos empresariales y búsqueda",
    zapier: "Zaps y acciones de apps",
    mixpanel: "Eventos de analítica de producto",
    cloudinary: "Recursos, medios y transformaciones",
    calcom: "Reservas y disponibilidad",
    amplitude: "Gráficos, paneles y experimentos",
    sanity: "Contenido, esquemas y conjuntos de datos",
    contentful: "Entradas, recursos y tipos de contenido",
    coda: "Documentos, páginas y tablas",
    trello: "Tableros, listas y tarjetas",
    basecamp: "Proyectos, tareas pendientes y mensajes",
    shortcut: "Historias, epics e iteraciones",
    lucid: "Diagramas y documentos",
    typeform: "Formularios, respuestas y contactos",
    jotform: "Formularios y envíos",
    attio: "Registros de CRM, notas y tareas",
    pipedrive: "Oportunidades, contactos y actividades",
    klaviyo: "Campañas, flujos y perfiles",
    granola: "Notas y transcripciones de reuniones",
    fireflies: "Transcripciones y resúmenes de reuniones",
    ramp: "Gastos, tarjetas y reembolsos",
    mercury: "Cuentas, transacciones y tarjetas",
    plaid: "Diagnóstico y uso de la integración",
    make: "Escenarios y automatizaciones",
    pipedream: "Acciones en miles de apps",
    gitlab: "Incidencias, merge requests y CI",
    sentry: "Errores, trazas y versiones",
    neon: "Proyectos de Postgres y consultas",
    supabase: "Proyectos, base de datos y autenticación",
    prisma: "Proyectos de Postgres y consultas",
    vercel: "Proyectos, despliegues y registros",
    netlify: "Sitios, despliegues y compilaciones",
    railway: "Servicios, despliegues y registros",
    cloudflare: "Workers, KV, D1 y bindings",
    huggingface: "Modelos, conjuntos de datos y Spaces del Hub",
    datadog: "Métricas, registros y monitores",
    buildkite: "Pipelines, compilaciones y agentes",
    posthog: "Analítica de producto, flags e insights",
    grafana: "Métricas, registros, paneles y alertas",
    newrelic: "Datos de observabilidad y alertas",
    honeycomb: "Trazas, consultas y SLO",
    incidentio: "Incidentes, alertas y guardias",
    launchdarkly: "Feature flags y experimentos",
    postman: "Colecciones, APIs y workspaces",
    aws: "APIs, documentación y recursos de AWS",
    digitalocean: "Apps y despliegues de App Platform",
    pulumi: "Stacks, recursos y despliegues",
    planetscale: "Bases de datos, ramas y consultas",
    clickhouse: "Servicios y consultas de ClickHouse Cloud",
    motherduck: "Bases de datos DuckDB y SQL",
    hex: "Proyectos y preguntas sobre datos",
    exa: "Búsqueda web y de código",
    tavily: "Búsqueda web, extracción y rastreo",
    firecrawl: "Búsqueda web, scraping y rastreo",
    apify: "Actors, scraping web y conjuntos de datos",
    mapbox: "Mapas, geocodificación e indicaciones"
  },
  commands: {
    compact: { label: "Compactar", detail: "Resumir ahora el contexto anterior" },
    goal: { label: "Objetivo", detail: "No parar a preguntar hasta terminar la tarea" },
    hooks: { label: "Hooks", detail: "Ver, permitir y activar lo que aquí se ejecuta solo" },
    mcp: { label: "Conectores", detail: "Ver, añadir y activar conectores MCP" },
    skills: { label: "Skills", detail: "Ver, añadir y activar skills y plugins" },
    permissions: { label: "Permisos", detail: "Lo que se ejecuta sin preguntar, reglas y sandbox" },
    dashboard: { label: "Panel", detail: "KPI, rankings, datos de negocio u operativos" },
    planner: {
      label: "Planificador",
      detail: "Viajes, horarios, rutas, programas y planes de decisión"
    },
    tracker: { label: "Seguimiento", detail: "Fitness, hábitos, salud, progreso, notas y rutinas" },
    whiteboard: { label: "Pizarra", detail: "Marcos que arrastras, redimensionas y anotas" },
    widget: {
      label: "Widget integrado",
      detail: "Tabla, tarjetas, lista de verificación, métricas o línea de tiempo compactas"
    },
    table: {
      label: "Tabla",
      detail: "Comparación estructurada rápida o tabla extraída en el chat"
    },
    artifact: {
      label: "Archivo HTML",
      detail: "App, página, prototipo o documento autónomo de uso general"
    },
    research: { label: "Investigar", detail: "Reunir fuentes actuales y sintetizar los hallazgos" },
    report: {
      label: "Informe",
      detail: "Página de informe diseñada a partir de fuentes o de tu propio contenido"
    },
    compare: { label: "Comparar", detail: "Criterios, pros y contras y recomendación" },
    summarize: { label: "Resumir", detail: "Condensar el contexto en decisiones y próximos pasos" },
    review: {
      label: "Revisar",
      detail: "Hallazgos por prioridad y un veredicto sobre el cambio"
    },
    debug: {
      label: "Depurar",
      detail: "Reproducir, examinar la evidencia, corregir la causa raíz"
    },
    fix: { label: "Corregir", detail: "Corrección puntual con verificación" },
    test: { label: "Probar", detail: "Añadir o ejecutar pruebas de comportamiento específicas" },
    verify: { label: "Verificar", detail: "Comprobar la implementación de principio a fin" },
    refactor: {
      label: "Refactorizar",
      detail: "Mejorar la estructura sin cambiar el comportamiento"
    },
    explain: {
      label: "Explicar",
      detail: "Explicación fundamentada de código, archivos o conceptos"
    },
    security: {
      label: "Seguridad",
      detail: "Inspeccionar inyecciones, permisos, secretos, autenticación y fugas de datos"
    },
    commit: { label: "Hacer commit", detail: "Dividir los cambios en commits limpios y crearlos" },
    init: {
      label: "Preparar el proyecto",
      detail: "Escribir o actualizar AGENTS.md para este proyecto"
    },
    plan: { label: "Planificar", detail: "Supuestos, pasos, riesgos y validación" },
    prototype: {
      label: "Prototipo",
      detail: "Prototipo de interacción utilizable o demo de diseño"
    },
    handoff: {
      label: "Continuar después",
      detail: "Resumen para continuar con archivos, estado y próximos pasos"
    }
  },
  sharedChatSummary: "Un chat general para preguntas, archivos y tareas auxiliares."
};
