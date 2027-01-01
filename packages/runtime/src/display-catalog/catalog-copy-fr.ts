import type { CatalogCopy } from "./catalog-copy-types.js";

export const CATALOG_COPY_FR: CatalogCopy = {
  providers: {
    mokun: "S’exécute sur cet ordinateur · avec llama.cpp",
    lmstudio: "Exécutez des modèles en local avec LM Studio",
    ollama: "Exécutez des modèles en local avec Ollama",
    llamacpp: "Exécutez des modèles en local avec llama-server",
    openrouter: "Accédez à plus de 200 modèles avec une seule API",
    anthropic: "Modèles Claude d’Anthropic",
    openai: "GPT-5.6, série o et plus encore",
    azure: "Déploiements Azure OpenAI et Microsoft Foundry",
    gemini: "Gemini 3.x Pro et Flash",
    deepseek: "DeepSeek V4 et modèles de raisonnement R1",
    mistral: "Mistral Large, Codestral et plus encore",
    xai: "Modèles Grok de xAI",
    groq: "Inférence rapide pour les modèles open source",
    together: "Modèles open source, rapides et abordables",
    fireworks: "Inférence rapide pour les modèles affinés",
    edenai: "Une seule clé pour les modèles de plusieurs fournisseurs, facturée via Eden AI",
    cerebras: "Inférence très rapide pour les modèles à poids ouverts",
    sambanova: "Inférence rapide pour les modèles à poids ouverts",
    deepinfra: "Hébergement économique pour les modèles à poids ouverts",
    novita: "Hébergement économique pour les modèles à poids ouverts",
    nebius: "Modèles à poids ouverts sur Nebius Token Factory",
    moonshot: "Modèles Kimi directement chez l’éditeur",
    zai: "Modèles GLM directement chez l’éditeur",
    dashscope: "Modèles Qwen via DashScope",
    minimax: "Modèles MiniMax directement chez l’éditeur",
    opencodego: "Modèles à poids ouverts dédiés au code avec l’abonnement OpenCode Go",
    chatgpt: "Utilisez votre abonnement ChatGPT\u00a0: connexion directe, sans clé d’API",
    custom: "Tout point de terminaison compatible OpenAI"
  },
  connectors: {
    higgsfield: "Génération d’images et de vidéos",
    fal: "Modèles d’images et de vidéos",
    recraft: "Génération d’images matricielles et vectorielles",
    bfl: "Génération d’images et de vidéos",
    ideogram: "Génération et retouche d’images",
    linear: "Tickets, projets et cycles",
    notion: "Pages et bases de données",
    atlassian: "Jira, Confluence et Bitbucket",
    stripe: "Clients, factures et paiements",
    square: "Paiements, catalogue et commandes",
    canva: "Designs, ressources et kits de marque",
    miro: "Tableaux et collaboration",
    clickup: "Tâches, documents et espaces",
    todoist: "Tâches et projets",
    airtable: "Bases, tables et enregistrements",
    paypal: "Données de commerce et de paiement",
    monday: "Tableaux, éléments et mises à jour",
    intercom: "Conversations et contacts",
    webflow: "Éléments du CMS et structure du site",
    wix: "Sites et données d’entreprise",
    dropbox: "Fichiers, dossiers et partage",
    egnyte: "Fichiers d’entreprise et recherche",
    zapier: "Zaps et actions d’apps",
    mixpanel: "Événements d’analyse produit",
    cloudinary: "Ressources, médias et transformations",
    calcom: "Réservations et disponibilités",
    amplitude: "Graphiques, tableaux de bord et expériences",
    sanity: "Contenu, schémas et jeux de données",
    contentful: "Entrées, ressources et types de contenu",
    coda: "Documents, pages et tables",
    trello: "Tableaux, listes et cartes",
    basecamp: "Projets, tâches et messages",
    shortcut: "Stories, epics et itérations",
    lucid: "Diagrammes et documents",
    typeform: "Formulaires, réponses et contacts",
    jotform: "Formulaires et soumissions",
    attio: "Fiches CRM, notes et tâches",
    pipedrive: "Affaires, contacts et activités",
    klaviyo: "Campagnes, flux et profils",
    granola: "Notes et transcriptions de réunions",
    fireflies: "Transcriptions et résumés de réunions",
    ramp: "Dépenses, cartes et notes de frais",
    mercury: "Comptes, transactions et cartes",
    plaid: "Diagnostic et usage de l’intégration",
    make: "Scénarios et automatisations",
    pipedream: "Actions dans des milliers d’apps",
    gitlab: "Tickets, merge requests et CI",
    sentry: "Erreurs, traces et versions",
    neon: "Projets Postgres et requêtes",
    supabase: "Projets, base de données et authentification",
    prisma: "Projets Postgres et requêtes",
    vercel: "Projets, déploiements et journaux",
    netlify: "Sites, déploiements et builds",
    railway: "Services, déploiements et journaux",
    cloudflare: "Workers, KV, D1 et bindings",
    huggingface: "Modèles, jeux de données et Spaces du Hub",
    datadog: "Métriques, journaux et moniteurs",
    buildkite: "Pipelines, builds et agents",
    posthog: "Analyse produit, flags et insights",
    grafana: "Métriques, journaux, tableaux de bord et alertes",
    newrelic: "Données d’observabilité et alertes",
    honeycomb: "Traces, requêtes et SLO",
    incidentio: "Incidents, alertes et astreintes",
    launchdarkly: "Feature flags et expériences",
    postman: "Collections, API et espaces de travail",
    aws: "API, documentation et ressources AWS",
    digitalocean: "Applications et déploiements App Platform",
    pulumi: "Stacks, ressources et déploiements",
    planetscale: "Bases de données, branches et requêtes",
    clickhouse: "Services et requêtes ClickHouse Cloud",
    motherduck: "Bases de données DuckDB et SQL",
    hex: "Projets et analyses de données",
    exa: "Recherche sur le web et dans le code",
    tavily: "Recherche web, extraction et exploration",
    firecrawl: "Recherche web, scraping et exploration",
    apify: "Actors, scraping web et jeux de données",
    mapbox: "Cartes, géocodage et itinéraires"
  },
  commands: {
    compact: { label: "Compacter", detail: "Résumer maintenant l’ancien contexte" },
    goal: {
      label: "Objectif",
      detail: "Continuer sans vous interrompre jusqu’à la fin de la tâche"
    },
    clear: {
      label: "Nouveau chat",
      detail: "Commencer un nouveau chat ; celui-ci reste dans la liste"
    },
    resume: { label: "Reprendre", detail: "Retrouver un ancien chat et le poursuivre" },
    model: { label: "Modèle", detail: "Choisir le modèle et son niveau de réflexion" },
    context: {
      label: "Contexte",
      detail: "Ce qui remplit la fenêtre de contexte, tokens utilisés"
    },
    memory: { label: "Mémoire", detail: "Voir et modifier ce que Mokun retient" },
    agents: { label: "Agents", detail: "Voir, ajouter et modifier agents et automatisations" },
    hooks: { label: "Hooks", detail: "Voir, autoriser et activer ce qui s’exécute seul ici" },
    mcp: { label: "Connecteurs", detail: "Voir, ajouter et activer des connecteurs MCP" },
    skills: { label: "Skills", detail: "Voir, ajouter et activer des skills et des plugins" },
    permissions: {
      label: "Autorisations",
      detail: "Ce qui s’exécute sans demander, règles et sandbox"
    },
    dashboard: {
      label: "Tableau de bord",
      detail: "KPI, classements, données métier ou opérationnelles"
    },
    planner: {
      label: "Planificateur",
      detail: "Voyages, horaires, itinéraires, programmes et plans de décision"
    },
    tracker: { label: "Suivi", detail: "Forme, habitudes, santé, progrès, notes et routines" },
    whiteboard: {
      label: "Tableau blanc",
      detail: "Cadres à déplacer, redimensionner et annoter"
    },
    widget: {
      label: "Widget intégré",
      detail: "Tableau, cartes, liste de contrôle, indicateurs ou chronologie natifs et compacts"
    },
    table: {
      label: "Tableau",
      detail: "Comparaison structurée rapide ou tableau extrait dans le chat"
    },
    artifact: {
      label: "Fichier HTML",
      detail: "App, page, prototype ou document autonome à usage général"
    },
    research: {
      label: "Recherche",
      detail: "Rassembler des sources récentes et synthétiser les résultats"
    },
    report: {
      label: "Rapport",
      detail: "Page de rapport conçue à partir de sources ou de votre propre contenu"
    },
    compare: { label: "Comparer", detail: "Critères, compromis et recommandation" },
    summarize: {
      label: "Résumer",
      detail: "Condenser le contexte en décisions et prochaines actions"
    },
    review: {
      label: "Relire",
      detail: "Problèmes classés par priorité et verdict sur la modification"
    },
    debug: {
      label: "Déboguer",
      detail: "Reproduire, examiner les indices, corriger la cause racine"
    },
    fix: { label: "Corriger", detail: "Réparation ciblée avec vérification" },
    test: { label: "Tester", detail: "Ajouter ou exécuter des tests de comportement ciblés" },
    verify: { label: "Vérifier", detail: "Vérifier l’implémentation de bout en bout" },
    refactor: {
      label: "Refactoriser",
      detail: "Améliorer la structure sans changer le comportement"
    },
    explain: {
      label: "Expliquer",
      detail: "Explication argumentée de code, de fichiers ou de concepts"
    },
    security: {
      label: "Sécurité",
      detail: "Inspecter injections, autorisations, secrets, authentification et fuites de données"
    },
    commit: {
      label: "Commiter",
      detail: "Répartir les modifications en commits propres et les créer"
    },
    init: {
      label: "Préparer le projet",
      detail: "Rédiger ou mettre à jour AGENTS.md pour ce projet"
    },
    plan: { label: "Plan", detail: "Hypothèses, étapes, risques et validation" },
    prototype: {
      label: "Prototype",
      detail: "Prototype d’interaction utilisable ou démo de design"
    },
    handoff: {
      label: "Continuer plus tard",
      detail: "Résumé de reprise avec fichiers, état et prochaines étapes"
    }
  },
  sharedChatSummary:
    "Un chat général pour vos questions, vos fichiers et vos petites tâches du quotidien."
};
