import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "fr". */
export const AGENT_TEMPLATE_TEXT_FR: AgentTemplateText = {
  "morning-briefing": {
    title: "Briefing du matin",
    description: "Chaque matin en semaine, un court aperçu de l’essentiel du jour.",
    instruction:
      "Préparez un court briefing pour aujourd’hui. Cherchez sur le web les actualités des sujets que je suis, listez les tâches ouvertes de mes notes et tenez le tout sur un seul écran. Commencez par le plus important."
  },
  "weekly-review": {
    title: "Brouillon de bilan hebdomadaire",
    description: "Le vendredi après-midi : un brouillon de ce qui est fait et de la suite.",
    instruction:
      "Parcourez les fichiers et les notes modifiés cette semaine et rédigez un bilan hebdomadaire : ce qui est fait, ce qui reste ouvert et trois priorités pour la semaine prochaine. Restez factuel et tenez sur une page."
  },
  "page-watcher": {
    title: "Veille de page web",
    description:
      "Vérifie une page web toutes les quelques heures et ne signale que les changements.",
    instruction:
      "Ouvrez la page indiquée ci-dessous et comparez-la à ce que vous avez vu lors de la vérification précédente dans ce chat. Signalez uniquement ce qui a changé, par exemple un nouveau prix, une nouvelle entrée ou une date modifiée. Adresse de la page : (à saisir ici)"
  },
  "subscription-check": {
    title: "Contrôle des abonnements",
    description: "Le 1er de chaque mois : les paiements récurrents présents dans vos documents.",
    instruction:
      "Parcourez les relevés bancaires et les factures de ce projet et listez chaque paiement récurrent : nom, montant et périodicité. Signalez ce qui est nouveau ou plus cher que le mois dernier."
  },
  flashcards: {
    title: "Fiches de révision depuis les notes",
    description:
      "Les notes nouvelles ou modifiées d’un dossier deviennent des fiches question-réponse.",
    instruction:
      "Lisez les nouvelles notes listées ci-dessous et créez-en des fiches de révision : une question et une réponse courte par fiche, dans un fichier Markdown nommé d’après la note, dans le dossier de bibliothèque du projet (library/). Ignorez ce qui n’est qu’une liste de liens."
  },
  "overnight-research": {
    title: "Recherche de nuit",
    description: "Étudie un sujet pendant votre sommeil et prépare un résumé pour le matin.",
    instruction:
      "Étudiez à fond le sujet indiqué ci-dessous par des recherches web, comparez au moins trois sources indépendantes et rédigez un résumé avec la liste des sources. Signalez clairement ce qui est incertain. Sujet : (à saisir ici)"
  },
  "disk-backup-check": {
    title: "Contrôle du disque et des sauvegardes",
    description:
      "Chaque jour, alerte si l’espace libre baisse ou si la dernière sauvegarde est ancienne.",
    instruction:
      "Vérifiez avec df l’espace libre du disque principal et, si mes notes nomment un dossier de sauvegarde, l’ancienneté de son fichier le plus récent. Signalez-le uniquement s’il reste moins de 15 % d’espace libre ou si la sauvegarde la plus récente date de plus de sept jours."
  },
  "invoice-sorter": {
    title: "Tri des factures",
    description:
      "Nouveaux PDF d’un dossier : les factures sont listées dans une note, le reste est laissé tel quel.",
    instruction:
      "Examinez chaque nouveau PDF listé ci-dessous. S’il s’agit d’une facture, ajoutez une ligne à une note « Factures » dans le dossier de bibliothèque du projet (library/) : date, fournisseur, montant et nom du fichier. Ne renommez ni ne déplacez aucun fichier, laissez les autres fichiers où ils sont et n’en parlez pas."
  },
  "scan-to-archive": {
    title: "Du scan à l’archive classée",
    description:
      "Les nouveaux scans sont lus par reconnaissance de texte et enregistrés comme notes disponibles dans la recherche.",
    instruction:
      "Lisez chaque nouveau scan listé ci-dessous avec workspace_read, qui reconnaît le texte d’un scan. Enregistrez son texte comme note Markdown dans un dossier « Archives » de la bibliothèque du projet (library/Archives/), nommée d’après son contenu (date, expéditeur, objet). Ne déplacez ni ne renommez le scan. Listez en une ligne chaque note enregistrée."
  },
  "voice-memo-tasks": {
    title: "Mémo vocal en tâches",
    description: "Les nouveaux mémos vocaux sont transcrits et transformés en liste de tâches.",
    instruction:
      "Lisez chaque nouveau mémo vocal listé ci-dessous avec workspace_read, qui transcrit l’audio, et extrayez-en toutes les tâches et tous les engagements. Écrivez-les sous forme de liste de contrôle avec la date du mémo et gardez mes propres mots autant que possible."
  },
  "error-screenshot": {
    title: "Capture d’erreur vers diagnostic",
    description:
      "Une nouvelle capture d’écran d’erreur reçoit une cause probable et une solution à essayer.",
    instruction:
      "Examinez chaque nouvelle capture d’écran listée ci-dessous. Si elle montre un message d’erreur, lisez-le, nommez la cause la plus probable et proposez la première solution à essayer. Si elle montre autre chose, ne la signalez pas."
  },
  "contract-deadlines": {
    title: "Échéances des contrats",
    description:
      "Les nouveaux contrats sont analysés pour les préavis, reconductions et échéances.",
    instruction:
      "Lisez chaque nouveau contrat listé ci-dessous et relevez les parties, la date de début, le préavis, les reconductions automatiques et toutes les échéances. Ajoutez les dates à une liste d’échéances dans le dossier de bibliothèque du projet (library/) et signalez ce qui arrive à terme sous 60 jours."
  },
  "photo-renamer": {
    title: "Liste de renommage des photos",
    description:
      "Pour les photos exportées, un nom daté est proposé ; les fichiers restent où ils sont.",
    instruction:
      "Pour chaque nouvelle photo listée ci-dessous, déterminez sa date et son heure de prise de vue et proposez un nom au format année-mois-jour_heure-minute avec l’extension d’origine. Ajoutez les paires ancien nom / nouveau nom à une liste « Photos » dans le dossier de bibliothèque du projet (library/). Ne renommez ni ne déplacez aucune photo."
  },
  textprofi: {
    title: "Relecteur de texte",
    description:
      "Peaufine tout texte que vous lui confiez : plus clair, plus court, dans votre ton.",
    instruction:
      "Améliorez le texte que je vous donne. Corrigez l’orthographe et la grammaire, rendez-le plus clair et plus court, et conservez mon ton ainsi que la langue dans laquelle il est écrit. Renvoyez uniquement le texte amélioré, puis une courte liste de vos modifications."
  },
  translator: {
    title: "Traducteur avec glossaire",
    description: "Traduit un texte en respectant vos propres termes d’un fichier de glossaire.",
    instruction:
      "Traduisez le texte que je vous donne dans la langue que je demande. Si le projet contient un fichier nommé glossary.md, utilisez ses termes exactement comme indiqués. Laissez inchangés les noms, les nombres et la mise en forme, et signalez les termes dont vous n’étiez pas sûr."
  },
  "meeting-notes": {
    title: "Notes de réunion en tâches et suivi",
    description:
      "Transforme des notes de réunion brutes en décisions, tâches avec responsable et brouillon d’e-mail de suivi.",
    instruction:
      "Transformez les notes de réunion que je vous donne en trois parties : les décisions, les tâches avec un responsable et une échéance, et un court brouillon d’e-mail de suivi pour les participants. Signalez ce qui est flou sous forme de question plutôt que de deviner."
  },
  "code-reviewer": {
    title: "Relecteur de code",
    description:
      "Passe en revue vos derniers changements à la recherche de bugs, de risques et de tests manquants.",
    instruction:
      "Passez en revue avec git diff les changements non commités du projet. Cherchez les bugs, les hypothèses risquées, la gestion d’erreurs absente et les tests manquants. Listez les constats par gravité avec le fichier et la ligne, et dites clairement quand vous ne trouvez rien."
  },
  "reply-draft": {
    title: "Brouillon de réponse",
    description: "Collez un message et obtenez une réponse prête à envoyer, dans votre ton.",
    instruction:
      "Rédigez une réponse au message que je colle. Adaptez-vous au ton du message et à mon style habituel, répondez à chaque question posée et restez bref. Si une décision de ma part est nécessaire, indiquez-la en une phrase à la fin."
  },
  "reminder-summary": {
    title: "Rappel avec résumé",
    description:
      "Une seule fois, à l’heure de votre choix : vous le rappelle et résume l’essentiel.",
    instruction:
      "Rappelez-moi le sujet indiqué ci-dessous à l’heure programmée. Résumez en cinq lignes ce que j’ai besoin de savoir, à partir des notes du projet et, si nécessaire, d’une recherche web, et indiquez la prochaine action. Sujet : (à saisir ici)"
  }
};
