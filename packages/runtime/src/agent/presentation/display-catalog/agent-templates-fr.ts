import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "fr". */
export const AGENT_TEMPLATE_TEXT_FR: AgentTemplateText = {
  "morning-briefing": {
    title: "Briefing du matin",
    description: "Chaque matin en semaine\u00a0: un bref aperçu de l’essentiel du jour.",
    instruction:
      "Préparez un bref briefing pour aujourd’hui. Recherchez sur le web l’actualité des sujets que je suis, recensez les tâches en attente dans mes notes et faites tenir le tout sur un seul écran. Commencez par le plus important."
  },
  "weekly-review": {
    title: "Brouillon de bilan hebdomadaire",
    description:
      "Le vendredi après-midi\u00a0: un brouillon de ce qui a été accompli et des prochaines étapes.",
    instruction:
      "Parcourez les fichiers et les notes modifiés cette semaine et rédigez un bilan hebdomadaire\u00a0: ce qui a été accompli, ce qui reste en cours et trois priorités pour la semaine prochaine. Restez factuel et limitez-vous à une page."
  },
  "page-watcher": {
    title: "Veille de page web",
    description:
      "Consulte une page web plusieurs fois par jour et ne vous alerte qu’en cas de changement.",
    instruction:
      "Ouvrez la page indiquée ci-dessous et comparez-la à son état lors de la vérification précédente dans ce chat. Signalez uniquement ce qui a changé, par exemple un nouveau tarif, un nouvel élément ou une date modifiée. Adresse de la page\u00a0: (à saisir ici)"
  },
  "subscription-check": {
    title: "Suivi des abonnements",
    description:
      "Le 1er de chaque mois\u00a0: recense les paiements récurrents présents dans vos documents.",
    instruction:
      "Parcourez les relevés bancaires et les factures de ce projet et listez chaque paiement récurrent\u00a0: nom, montant et périodicité. Signalez tout paiement nouveau ou plus élevé que le mois dernier."
  },
  flashcards: {
    title: "Fiches de révision à partir des notes",
    description:
      "Transforme les notes ajoutées ou modifiées d’un dossier en fiches questions-réponses.",
    instruction:
      "Lisez les nouvelles notes listées ci-dessous et transformez-les en fiches de révision\u00a0: une question et une réponse courte par fiche, dans un fichier Markdown portant le nom de la note dans la bibliothèque du projet (library/). Ignorez les notes qui ne contiennent qu’une liste de liens."
  },
  "overnight-research": {
    title: "Recherche de nuit",
    description: "Étudie un sujet pendant la nuit et vous prépare une synthèse pour le matin.",
    instruction:
      "Approfondissez le sujet indiqué ci-dessous grâce à des recherches web, recoupez au moins trois sources indépendantes et rédigez une synthèse accompagnée de la liste des sources. Indiquez clairement tout point incertain. Sujet\u00a0: (à saisir ici)"
  },
  "disk-backup-check": {
    title: "Contrôle du disque et des sauvegardes",
    description:
      "Chaque jour\u00a0: vous alerte si l’espace libre devient faible ou si la dernière sauvegarde date.",
    instruction:
      "Vérifiez avec df l’espace libre du disque principal et, si mes notes mentionnent un dossier de sauvegarde, l’ancienneté de son fichier le plus récent. Signalez-le uniquement s’il reste moins de 15\u00a0% d’espace libre ou si la sauvegarde la plus récente date de plus de sept jours."
  },
  "invoice-sorter": {
    title: "Tri des factures",
    description:
      "Nouveaux PDF d’un dossier\u00a0: recense les factures dans une note et laisse les autres fichiers intacts.",
    instruction:
      "Examinez chaque nouveau PDF listé ci-dessous. S’il s’agit d’une facture, ajoutez une ligne à une note «\u202fFactures\u202f» dans la bibliothèque du projet (library/)\u00a0: date, fournisseur, montant et nom du fichier. Ne renommez ni ne déplacez aucun fichier, laissez les autres fichiers en place et ne les mentionnez pas."
  },
  "scan-to-archive": {
    title: "Scans vers archives indexées",
    description:
      "Lit les nouveaux scans par reconnaissance de texte et les enregistre comme notes indexées.",
    instruction:
      "Lisez chaque nouveau scan listé ci-dessous avec workspace_read, qui en reconnaît le texte. Enregistrez ce texte au format Markdown dans un dossier «\u202fArchives\u202f» de la bibliothèque du projet (library/Archives/), en nommant chaque note d’après son contenu (date, expéditeur, objet). Ne déplacez ni ne renommez le scan. Récapitulez chaque note enregistrée sur une ligne."
  },
  "voice-memo-tasks": {
    title: "Mémos vocaux en tâches",
    description: "Transcrit les nouveaux mémos vocaux et les transforme en liste de tâches.",
    instruction:
      "Lisez chaque nouveau mémo vocal listé ci-dessous avec workspace_read, qui transcrit l’audio, et extrayez-en toutes les tâches et tous les engagements. Rédigez-les sous forme de liste de contrôle datée du mémo, en conservant autant que possible ma propre formulation."
  },
  "error-screenshot": {
    title: "Diagnostic d’une capture d’erreur",
    description:
      "Identifie la cause probable d’une capture d’écran d’erreur et propose une piste de solution.",
    instruction:
      "Examinez chaque nouvelle capture d’écran listée ci-dessous. Si elle affiche un message d’erreur, lisez-le, indiquez la cause la plus probable et proposez une première solution à essayer. Si elle montre autre chose, ignorez-la."
  },
  "contract-deadlines": {
    title: "Échéances des contrats",
    description:
      "Analyse les nouveaux contrats pour en extraire les préavis, reconductions et échéances.",
    instruction:
      "Lisez chaque nouveau contrat listé ci-dessous et relevez les parties, la date de début, le préavis, les reconductions automatiques et toutes les échéances. Ajoutez ces dates à une liste d’échéances dans la bibliothèque du projet (library/) et signalez tout ce qui arrive à terme dans les 60 jours."
  },
  "photo-renamer": {
    title: "Liste de renommage des photos",
    description:
      "Propose un nom daté pour chaque photo exportée dans une liste, sans toucher aux fichiers.",
    instruction:
      "Pour chaque nouvelle photo listée ci-dessous, déterminez sa date et son heure de prise de vue et proposez un nom au format année-mois-jour_heure-minute avec l’extension d’origine. Ajoutez chaque correspondance ancien nom / nouveau nom à une liste «\u202fPhotos\u202f» dans la bibliothèque du projet (library/). Ne renommez ni ne déplacez aucune photo."
  },
  textprofi: {
    title: "Relecteur de texte",
    description:
      "Peaufine n’importe quel texte\u00a0: plus clair, plus concis, tout en gardant votre ton.",
    instruction:
      "Améliorez le texte que je vous transmets. Corrigez l’orthographe et la grammaire, rendez-le plus clair et plus concis, tout en conservant mon ton et sa langue d’origine. Renvoyez uniquement le texte amélioré, suivi d’une brève liste de vos modifications."
  },
  translator: {
    title: "Traducteur avec glossaire",
    description: "Traduit vos textes en respectant la terminologie de votre fichier de glossaire.",
    instruction:
      "Traduisez le texte que je vous transmets dans la langue demandée. Si le projet contient un fichier glossary.md, employez exactement les termes qu’il définit. Conservez les noms propres, les nombres et la mise en forme tels quels, et signalez tout terme incertain."
  },
  "meeting-notes": {
    title: "Notes de réunion en tâches et suivi",
    description:
      "Transforme vos notes de réunion brutes en décisions, tâches attribuées et brouillon d’e-mail de suivi.",
    instruction:
      "Transformez les notes de réunion que je vous transmets en trois parties\u00a0: les décisions prises, les tâches avec responsable et échéance, et un court brouillon d’e-mail de suivi pour les participants. Formulez tout point flou en question plutôt que de le deviner."
  },
  "code-reviewer": {
    title: "Relecteur de code",
    description:
      "Passe en revue vos dernières modifications pour repérer les bugs, les risques et les tests manquants.",
    instruction:
      "Passez en revue avec git diff les modifications non commitées du projet. Recherchez les bugs, les hypothèses risquées, les erreurs non gérées et les tests manquants. Classez vos constats par gravité avec le fichier et la ligne, et indiquez clairement si vous ne relevez rien."
  },
  "reply-draft": {
    title: "Brouillon de réponse",
    description:
      "Collez un message pour obtenir une réponse prête à envoyer, fidèle à votre ton.",
    instruction:
      "Rédigez une réponse au message que je colle. Adaptez-vous au ton du message et à mon style habituel, répondez à chaque question et restez concis. Si une décision de ma part est requise, signalez-la en une phrase à la fin."
  },
  "reminder-summary": {
    title: "Rappel avec résumé",
    description:
      "Une seule fois, à l’heure de votre choix\u00a0: vous rappelle le sujet et en résume l’essentiel.",
    instruction:
      "Rappelez-moi le sujet indiqué ci-dessous à l’heure prévue. Résumez en cinq lignes l’essentiel à savoir, à partir des notes du projet et d’une recherche web si nécessaire, puis indiquez la prochaine action. Sujet\u00a0: (à saisir ici)"
  }
};
