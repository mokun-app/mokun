/** Status prose in French (display catalog). */

import { AGENT_REFUSAL_PROSE_FR } from "./agent-refusal-prose-fr.js";
import { EXPORT_NOTE_PROSE_FR } from "./export-note-prose-fr.js";
import type { StatusProseTable } from "./status-prose-en.js";

export const STATUS_PROSE_FR: StatusProseTable = {
  ...AGENT_REFUSAL_PROSE_FR,
  ...EXPORT_NOTE_PROSE_FR,
  "error.notice": "{title}\u00a0: {detail}",
  "error.stopped_by_user": "Arrêté par l’utilisateur",
  "error.title.out_of_credits": "Crédits épuisés",
  "error.title.rate_limited": "Trop de requêtes",
  "error.title.provider_unavailable": "Fournisseur indisponible",
  "error.title.provider_rejected": "Le fournisseur a refusé la requête",
  "error.title.circuit_open": "Fournisseur temporairement en pause",
  "error.title.invalid_layout": "Mokun a bloqué une requête invalide",
  "error.title.model_output_rejected": "La réponse a été refusée",
  "error.title.cancelled": "Requête annulée",
  "error.title.malformed_sse": "La réponse reçue est corrompue",
  "error.title.stream_stalled": "La réponse s’est interrompue",
  "error.title.provider_crashed": "Le modèle s’est arrêté de façon inattendue",
  "error.title.model_unloaded": "Modèle déchargé",
  "error.title.context_window_too_small": "Contexte du modèle trop petit",
  "error.title.deployment_not_found": "Déploiement Azure introuvable",
  "error.title.local_model_failed": "Le modèle n’a pas pu démarrer",
  "error.title.model_not_found": "Modèle indisponible",
  "error.title.chatgpt_signin": "Connexion à ChatGPT requise",
  "error.title.chatgpt_usage_limit": "Limite d’utilisation de ChatGPT atteinte",
  "error.title.provider_unselected": "Aucun modèle configuré",
  "error.title.provider_not_set_up": "Fournisseur non configuré",
  "error.title.timeout": "Délai de réponse dépassé",
  "error.title.auth_failed": "Échec de l’authentification",
  "error.title.unreachable": "Fournisseur injoignable",
  "error.title.response_failed": "La réponse a échoué",
  "error.title.request_failed": "La requête a échoué",
  "error.title.request_preparation": "Préparation de la requête impossible",
  "error.detail.out_of_credits":
    "Le fournisseur sélectionné n’a plus de solde de tokens. Rechargez votre compte, puis continuez.",
  "error.detail.rate_limited":
    "Le fournisseur limite temporairement le nombre de requêtes. Patientez un instant, puis continuez.",
  "error.detail.server_error":
    "Le fournisseur a rencontré une erreur serveur. Réessayez dans un instant.",
  "error.detail.http_rejected": "Le fournisseur a refusé la requête (HTTP {status}). {reason}",
  "error.detail.rejected_before_start":
    "Le fournisseur a refusé cette requête avant le début de la génération.",
  "error.detail.circuit_open":
    "Le fournisseur a échoué à plusieurs reprises\u202f; Mokun a brièvement mis les requêtes en pause.",
  "error.detail.invalid_layout":
    "Mokun s’est arrêté avant d’envoyer une requête non conforme au protocole du fournisseur.",
  "error.detail.model_output_rejected":
    "Le fournisseur a jugé la sortie du modèle invalide\u00a0: {reason} Continuez pour réessayer.",
  "error.detail.no_detail": "aucun détail n’a été fourni.",
  "error.detail.cancelled": "La requête au fournisseur a été annulée avant la fin.",
  "error.detail.malformed_sse":
    "Le fournisseur a envoyé des données illisibles par Mokun. Continuez pour réessayer.",
  "error.detail.stream_stalled":
    "Le fournisseur a cessé de transmettre la réponse en cours de route. Continuez pour réessayer.",
  "error.detail.provider_crashed":
    "Le serveur qui héberge le modèle s’est arrêté pendant la requête. Relancez-le, puis continuez.",
  "error.detail.model_unloaded":
    "Chargez le modèle sélectionné chez le fournisseur, puis réessayez.",
  "error.detail.context_window_too_small":
    "Ce modèle est chargé avec un contexte de {window} tokens\u202f; Mokun en demande au moins {needed} pour un chat. Rechargez-le avec un contexte plus grand (LM Studio\u00a0: Context Length) ou choisissez un autre modèle.",
  "error.detail.deployment_not_found":
    "Utilisez le nom de votre déploiement Azure comme identifiant du modèle (Fournisseurs → Azure → Déploiements), pas le nom du catalogue.",
  "error.detail.model_not_found":
    "Le fournisseur ne propose pas le modèle sélectionné\u202f; il a peut-être été renommé ou retiré. Choisissez un autre modèle dans le sélecteur, puis renvoyez votre message.",
  "error.detail.chatgpt_signin":
    "Ouvrez Fournisseurs, choisissez ChatGPT, sélectionnez «\u202fContinue with ChatGPT\u202f», puis renvoyez votre message.",
  "error.detail.chatgpt_usage_limit":
    "Vérifiez la limite de votre abonnement ChatGPT ou celle définie pour Mokun dans «\u202fUtilisation\u202f» des réglages ChatGPT (chatgpt.com/settings/usage), puis renvoyez votre message.",
  "chatgpt.signin.signed_out":
    "Vous n’êtes pas connecté à ChatGPT. Ouvrez Fournisseurs, choisissez ChatGPT et sélectionnez «\u202fContinue with ChatGPT\u202f».",
  "chatgpt.signin.needs_reauth":
    "La connexion à ChatGPT a expiré. Ouvrez Fournisseurs, choisissez ChatGPT et reconnectez-vous.",
  "chatgpt.signin.plan_usage_disabled":
    "L’utilisation de l’abonnement ChatGPT n’est pas activée pour cette connexion. Ouvrez Fournisseurs, choisissez ChatGPT et reconnectez-vous pour l’autoriser.",
  "chatgpt.signin.client":
    "OpenAI a refusé l’enregistrement de Mokun pour ChatGPT. Déconnectez-vous, puis reconnectez-vous.",
  "chatgpt.signin.unavailable":
    "Le service de connexion d’OpenAI est injoignable\u202f; la session ChatGPT n’a donc pas pu être renouvelée. Réessayez dans un instant.",
  "chatgpt.signin.declined": "La connexion a été refusée dans le navigateur.",
  "chatgpt.signin.not_finished": "La connexion n’a pas abouti ({reason}).",
  "chatgpt.signin.timed_out": "Délai de connexion dépassé",
  "chatgpt.signin.cancelled": "La connexion a été annulée",
  "chatgpt.signin.no_client": "OpenAI n’a pas émis de client pour cet enregistrement.",
  "chatgpt.signin.other_registration":
    "OpenAI a répondu pour un autre enregistrement. Reconnectez-vous.",
  "chatgpt.signin.no_id_token": "OpenAI n’a renvoyé aucun jeton d’identité.",
  "chatgpt.signin.other_account":
    "Il s’agit d’un autre compte ChatGPT. Déconnectez-vous d’abord pour changer de compte.",
  "chatgpt.signin.exchange_refused":
    "La connexion a été refusée ({detail}). OpenAI n’a pas émis de jetons pour cette connexion\u202f; l’abonnement ou l’espace de travail de ce compte n’autorise peut-être pas l’utilisation de ChatGPT dans d’autres apps.",
  "chatgpt.signin.failed": "La connexion a échoué\u00a0: {detail}",
  "discard.steering_echo":
    "L’assistant a repris des consignes internes de Mokun. Nouvel essai sans cette répétition.",
  "discard.empty_response": "Le modèle a renvoyé une réponse vide. Mokun réessaie.",
  "discard.repetition_stopped":
    "Mokun s’est arrêté après plusieurs sorties identiques. Essayez une consigne plus courte ou changez de modèle.",
  "discard.repetition_retry": "Mokun a arrêté une réponse répétitive et réessaie ce tour.",
  "discard.write_path":
    "Mokun a bloqué une tentative d’écriture vers un chemin interdit en cours de réponse et réoriente l’action.",
  "discard.fabricated_result":
    "Mokun a arrêté le tour\u00a0: le modèle a commencé à rédiger son propre résultat d’outil.",
  "discard.malformed_retry": (a) =>
    a.tools === undefined
      ? "L’appel d’outil était incomplet ou mal formé. Nouvel essai."
      : `L’appel d’outil était incomplet ou mal formé (${a.tools}). Nouvel essai.`,
  "discard.malformed_inband": (a) =>
    a.tools === undefined
      ? "L’appel d’outil était incomplet ou mal formé. Nouvel essai avec la syntaxe d’outils dans le texte."
      : `L’appel d’outil était incomplet ou mal formé (${a.tools}). Nouvel essai avec la syntaxe d’outils dans le texte.`,
  "discard.malformed_structured": (a) =>
    a.tools === undefined
      ? "L’appel d’outil était incomplet ou mal formé. Nouvel essai avec une sortie d’outil structurée."
      : `L’appel d’outil était incomplet ou mal formé (${a.tools}). Nouvel essai avec une sortie d’outil structurée.`,
  "discard.cut_call":
    "L’appel de {tool} a été coupé avant d’être complet et n’a pas été exécuté. Nouvel essai.",
  "discard.write_limit_artifact":
    "L’écriture du fichier a atteint la limite de tokens\u00a0: nouvel essai via l’outil dédié aux fichiers.",
  "discard.write_limit_data":
    "L’écriture du fichier a atteint la limite de tokens\u00a0: nouvel essai via le format de données structurées.",
  "discard.write_limit_replace":
    "L’écriture du fichier a atteint la limite de tokens\u00a0: nouvel essai par lecture puis remplacement sur le fichier existant.",
  "discard.write_limit_chunked":
    "L’écriture du fichier a atteint la limite de tokens\u00a0: nouvel essai en plusieurs parties avec {tools}.",
  "discard.stopped_mid_stream":
    "Interrompu en cours de réponse\u00a0: nouvel essai avec une approche corrigée.",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "Le fournisseur a jugé la sortie du modèle invalide." : `Le fournisseur a jugé l’appel d’outil (${a.tools}) invalide.`}${a.inband === undefined ? " Nouvel essai." : " Nouvel essai avec la syntaxe d’outils dans le texte."}`,
  "error.detail.provider_unselected": "Ajoutez un modèle pour obtenir des réponses.",
  "error.detail.provider_not_set_up": "Ce fournisseur n’a pas encore d’URL de base.",
  "error.detail.timeout":
    "Le fournisseur a mis trop de temps à répondre. Continuez pour réessayer.",
  "error.detail.auth_failed":
    "Mokun n’a pas pu se connecter au fournisseur. Vérifiez votre clé d’API ou la connexion dans Réglages › Fournisseurs.",
  "error.detail.provider_keys_pending":
    "Mokun n’a pas encore reçu les clés du fournisseur depuis le trousseau. Autorisez Mokun à accéder au trousseau, puis renvoyez votre message.",
  "error.detail.unreachable":
    "Mokun n’a pas pu joindre le fournisseur sélectionné. Vérifiez votre connexion Internet ou assurez-vous que votre serveur local est démarré.",
  "error.detail.local_model_out_of_memory":
    "Il demande plus de mémoire que cet ordinateur n’en a de libre. Choisissez une conversation plus courte, une version plus petite du modèle ou fermez d’autres applications, puis continuez.",
  "error.detail.local_model_unsupported":
    "Le moteur fourni avec Mokun ne peut pas encore exécuter ce type de modèle. Choisissez un autre modèle.",
  "error.detail.local_model_damaged":
    "Le fichier du modèle est endommagé. Supprimez le modèle et téléchargez-le à nouveau.",
  "error.detail.local_model_missing":
    "Le fichier du modèle est introuvable. Connectez le disque sur lequel il se trouve ou téléchargez-le à nouveau.",
  "error.detail.local_model_refused_options":
    "Le moteur n’a pas pu démarrer avec les réglages de ce modèle. Réinitialisez ses réglages pour experts ou revenez au moteur fourni avec Mokun, puis continuez.",
  "error.detail.local_model_not_started": "Le moteur n’a pas démarré. Continuez pour réessayer.",
  "error.detail.unreachable_local":
    "Aucun service n’écoute sur {host}\u00a0: le serveur de modèles local n’est pas démarré. Lancez-le, puis continuez.",
  "error.detail.unreachable_host":
    "Mokun n’a pas pu joindre {host}. Vérifiez votre connexion Internet et la disponibilité du fournisseur, puis continuez.",
  "error.detail.request_failed": "La requête au fournisseur a échoué. Continuez pour réessayer.",
  "error.detail.request_preparation": "Mokun n’a pas pu construire la requête\u00a0: {reason}",
  "progress.filming_frame": "Capture de l’image {index} sur {count}",
  "progress.encoding_gif_frame": "Encodage de l’image GIF {index} sur {count}",
  "progress.encoding_video_frame": "Encodage de l’image vidéo {index} sur {count}",
  "progress.encoding_mp4": "Encodage MP4",
  "progress.check.typecheck": "Vérification des types",
  "progress.check.eslint": "Analyse du code",
  "progress.check.python_lint": "Analyse du code Python",
  "progress.check.node_syntax": "Vérification de la syntaxe des scripts",
  "progress.check.audit": "Audit des dépendances",
  "progress.check.test": "Exécution des tests",
  "progress.running_named": "Exécution de {check}",
  "progress.running_check": "Exécution du contrôle {check}",
  "progress.scanning_code_quality": "Analyse de la qualité du code",
  "progress.checking_project_runs": "Vérification du lancement du projet",
  "progress.checking_script_integration": "Vérification de l’intégration des scripts",
  "progress.starting_browser": "Démarrage du navigateur",
  "progress.loading_model_little_memory":
    "Chargement du modèle. C’est lent, car il reste peu de mémoire vive ; fermez d’autres apps pour accélérer.",
  "progress.loading_page": "Chargement de {page}",
  "progress.running_checks_on": (a) =>
    `Exécution de ${a.count} ${Number(a.count) <= 1 ? "contrôle" : "contrôles"} sur ${a.page}`,
  "progress.taking_screenshot": "Capture d’écran",
  "progress.reading_scanned_pages":
    "Lecture des pages numérisées {range} sur {total} (OCR) · {file}",
  "progress.transcribing": "Transcription de {file}",
  "progress.converting_for_transcription": "Conversion de {file} pour la transcription",
  "progress.transcribing_percent": "Transcription de {file} · {percent}\u00a0%",
  "progress.summarizing": "Résumé de {host}",
  "progress.read_pages": "{done} pages lues sur {total} · {host}",
  "progress.rendering_in_browser": "Rendu de {host} dans un navigateur",
  "progress.loading_host": "Chargement de {host}",
  "progress.collecting_page": "Collecte de la page {index} sur {count} · {host}",
  "progress.crawling_page":
    "Exploration de la page {index} sur {max} max. · profondeur {depth} · {host}",
  "progress.planning_queries": "Planification des requêtes",
  "progress.round_searching": (a) =>
    `Tour ${a.round} · recherche de «\u202f${a.query}\u202f»${Number(a.more) > 0 ? ` (+${a.more})` : ""}`,
  "progress.round_reading": (a) =>
    `Tour ${a.round} · lecture de ${a.count} ${Number(a.count) <= 1 ? "page" : "pages"} (${a.hosts})`,
  "progress.round_coverage": (a) =>
    `Tour ${a.round} · vérification de la couverture (${a.count} ${Number(a.count) <= 1 ? "source lue" : "sources lues"})`,
  "progress.round_reframing":
    "Tour {round} · reformulation du sujet\u00a0: «\u202f{reframe}\u202f»",
  "progress.cross_checking": "Recoupement des informations sur {count} sources",
  "resume.already_running": "La génération est déjà en cours.",
  "resume.nothing_to_continue": "Aucune génération interrompue à reprendre.",
  "resume.load_model": "Chargez le modèle sélectionné avant de continuer.",
  "resume.pick_model": "Choisissez un autre modèle dans le sélecteur avant de continuer.",
  "resume.pick_provider": "Choisissez un fournisseur dans les réglages avant de continuer.",
  "resume.fix_azure": "Corrigez le nom du déploiement Azure avant de continuer.",
  "resume.invalid_request": "Le fournisseur a jugé la requête invalide.",
  "resume.fix_request":
    "Corrigez les paramètres de la requête au fournisseur ou au modèle avant de continuer.",
  "advisory.inline": "{title}\u00a0: {detail}",
  "advisory.kv_title":
    "La réutilisation du cache KV n’est que de {percent}\u00a0%\u202f; l’historique est recalculé à chaque tour",
  "advisory.kv_detail":
    "Sur llama-server, cela vient généralement de l’utilisation de plusieurs slots\u00a0: le cache KV est réparti sur `--parallel N` et les tours successifs tombent dans des slots différents. Servez une seule conversation avec `--parallel 1`. Si le fichier du modèle se trouve sur un volume réseau ou externe, ajoutez aussi `--no-mmap`, car le chargement des poids par le réseau bloque le préremplissage.",
  "advisory.envelope_title":
    "Le contexte du modèle est trop petit pour les réglages de Mokun\u00a0: {over} tokens au-delà des {window} disponibles ({prompt} + {completion})",
  "advisory.envelope_detail":
    "Démarrez un nouveau chat, choisissez un modèle doté d’un plus grand contexte ou réduisez la taille du contexte dans Réglages › Avancé › Contexte. D’ici là, chaque tour d’outils demande au serveur plus de place qu’il n’en dispose\u202f; celui-ci tronque ou refuse la requête et le cache KV est perdu.",
  "advisory.overshoot_title":
    "Le contexte du modèle est trop petit pour les réglages de Mokun\u00a0: {prompt} tokens prévus pour {window} disponibles",
  "advisory.overshoot_detail_lmstudio":
    "Augmentez la longueur de contexte dans les réglages de chargement de LM Studio, ou réduisez en conséquence la taille du contexte dans Réglages › Avancé › Contexte. Vous pouvez aussi choisir un modèle doté d’un plus grand contexte.",
  "advisory.overshoot_detail_server":
    "Choisissez un modèle doté d’un plus grand contexte, réduisez la taille du contexte dans Réglages › Avancé › Contexte pour l’adapter au serveur, ou augmentez celle du serveur (llama-server `--ctx-size`).",
  "advisory.underuse_title":
    "Seuls {prompt} des {window} tokens de contexte disponibles sont utilisés",
  "advisory.underuse_detail":
    "Augmenter la taille du contexte dans Réglages › Avancé › Contexte permet aux conversations de durer plus longtemps avant compactage. Comme le compactage entraîne une perte d’informations, une fenêtre inutilisée représente une marge gâchée.",
  "advisory.spec_title": "{model} prend en charge le décodage spéculatif (actuellement désactivé)",
  "advisory.identity_title": "Le modèle demandé ({model}) n’est pas déclaré par le serveur",
  "advisory.identity_detail":
    "Le seul modèle {source} actif est {observed}. Mokun ne suppose pas que ces identifiants sont des alias. Sélectionnez l’identifiant déclaré ou ajoutez une référence explicite au modèle avant de compter sur un comportement spécifique du catalogue.",
  "advisory.degraded_title": "{model} fonctionne en mode dégradé sur ce point de terminaison",
  "advisory.degraded_detail":
    "{reasons}. Mokun poursuit sans cette fonctionnalité, mais l’utilisation forcée d’outils ou la réflexion peuvent être moins fiables. Vérifiez les réglages du fournisseur ou de la route, ou choisissez une route compatible.",
  "harness.rolled_back": "Le harness a annulé des opérations ({subject})\u00a0: {cause}",
  "harness.demoted_block": "Le harness a assoupli un blocage invérifiable ({guard})",
  "error.detail.model_not_in_list":
    "«\u202f{model}\u202f» ne figure pas dans la liste actuelle des modèles de {provider}. Choisissez un autre modèle dans le sélecteur, puis renvoyez votre message.",
  "send.refused.running_elsewhere":
    "Ce chat est en cours d’exécution dans un autre processus Mokun. Attendez la fin de cette réponse, puis renvoyez votre message.",
  "plan.refused.decision": "Choisissez Approuver ou Demander des modifications.",
  "plan.refused.not_plan_mode": "Ce chat n’est plus en mode plan.",
  "plan.refused.generating": "Attendez la fin de la réponse en cours.",
  "plan.refused.no_plan": "Aucun plan n’attend d’approbation.",
  "plan.refused.stale": "Un plan plus récent a remplacé celui-ci.",
  "plan.refused.feedback_required": "Décrivez d’abord les modifications souhaitées.",
  "plan.refused.not_sent": "Impossible d’enregistrer votre réponse au plan. Réessayez.",
  "plan.refused.answered": "Ce plan a déjà reçu une réponse.",
  "plan.refused.no_steps": "Gardez au moins une étape du plan.",
  "import.error.unreadable": "Impossible de lire les fichiers sélectionnés.",
  "import.error.unrecognized": "Mokun ne reconnaît pas ce format d’export.",
  "import.error.download_list":
    "Ce fichier ne contient aucun chat, seulement les liens de téléchargement de Claude. Ouvrez ces liens dans le navigateur où vous êtes connecté à Claude, puis sélectionnez ici les archives ZIP téléchargées. Ces liens sont valables 24 heures.",
  "design.error.project_not_found": "Ce design est introuvable.",
  "design.error.no_pages": "Ce design n’a pas encore de pages.",
  "design.error.invalid_params": "La requête est incomplète.",
  "design.error.unknown_design_system": "Ce système de design n’existe plus.",
  "design.error.unavailable": "Cette option n’est pas disponible pour le moment.",
  "design.error.choose_code_folder": "Choisissez un dossier de code.",
  "design.error.code_folder_missing": "Le dossier de code choisi n’existe pas.",
  "design.error.code_folder_not_a_folder": "Le dossier de code choisi n’est pas un dossier.",
  "design.error.code_folder_reserved":
    "Mokun conserve ses propres données dans ce dossier. Choisissez un dossier de code qui vous appartient.",
  "design.error.render_failed": "Impossible de générer l’aperçu.",
  "design.error.stale":
    "Cette page a changé depuis que vous l’avez ouverte. Rechargez-la et réessayez.",
  "design.error.page_not_found": "Cette page est introuvable.",
  "design.error.presentation_not_opened":
    "La présentation n’a pas pu être ouverte dans Design\u00a0: {detail}",
  "design.error.page_busy": "Attendez que l’assistant ait terminé avec cette page.",
  "design.error.nothing_to_undo": "Il n’y a rien à annuler sur cette page.",
  "design.error.nothing_to_redo": "Il n’y a rien à rétablir sur cette page.",
  "design.error.version_unavailable": "Cette version n’est plus disponible.",
  "design.error.not_a_copy": "Cette page n’est pas la copie d’une autre page.",
  "design.error.source_gone": "La page dont celle-ci est la copie n’existe plus.",
  "design.error.save_failed": "La modification n’a pas pu être enregistrée.",
  "design.error.duplicate_failed": "Impossible de dupliquer le design.",
  "design.error.name_required": "Saisissez un nom.",
  "design.error.edit_no_text": "Choisissez un élément contenant du texte à modifier.",
  "design.error.edit_not_styleable": "Le style de cet élément ne peut pas être modifié ici.",
  "design.error.edit_property_refused": "Le mode édition ne modifie pas «\u202f{property}\u202f».",
  "design.error.edit_value_refused":
    "«\u202f{value}\u202f» n’est pas une valeur que le mode édition peut écrire.",
  "design.error.edit_not_a_token": "«\u202f{name}\u202f» n’est pas un design token.",
  "design.error.edit_tweak_unknown": "«\u202f{id}\u202f» n’est pas un réglage de cette page.",
  "design.error.edit_tweak_value": "La valeur ne convient pas au réglage «\u202f{id}\u202f».",
  "design.error.edit_text_split":
    "Ce texte est généré par la page ou découpé par le balisage\u202f; demandez à Mokun de le modifier.",
  "design.error.edit_text_changed":
    "Ce texte a changé depuis votre sélection\u202f; sélectionnez à nouveau l’élément.",
  "design.error.edit_text_ambiguous":
    "Ce texte apparaît {count} fois dans la page\u202f; demandez à Mokun de modifier l’occurrence souhaitée.",
  "design.error.system_folder_required":
    "Placez le système de design dans son propre dossier sous artifacts/.",
  "design.error.add_system_failed": "Impossible d’ajouter le système de design.",
  "design.error.import_failed": "Impossible d’importer le système de design\u00a0: {detail}",
  "design.error.import_source_missing": "L’élément sélectionné n’existe plus.",
  "design.error.import_unsupported":
    "Choisissez un dossier, une archive .zip, un fichier Markdown, un fichier Figma .fig ou un modèle PowerPoint (.pptx, .potx).",
  "design.error.import_too_many_files": "Le dossier contient plus de {count} fichiers.",
  "design.error.folder_too_large": "Le dossier dépasse la taille maximale.",
  "design.error.archive_too_large": "L’archive dépasse la taille maximale.",
  "design.error.file_too_large": "{file} dépasse la taille maximale.",
  "design.error.import_no_system":
    "Aucun système de design trouvé\u00a0: un fichier design-system.json, tokens.json, DESIGN.md ou README.md était attendu.",
  "design.error.import_empty": "{file} est vide.",
  "design.error.github_url_invalid":
    "Utilisez l’URL d’un dépôt GitHub\u00a0: https://github.com/<owner>/<repo>[/tree/<branch>/<folder>].",
  "design.error.repo_too_large": "Le dépôt dépasse la taille maximale.",
  "design.error.fetch_failed": "Impossible de récupérer le dépôt\u00a0: {detail}",
  "design.error.url_invalid": "Utilisez l’adresse web d’un site\u00a0: https://example.com/",
  "design.error.url_refused":
    "Cette adresse ne peut pas être ouverte d’ici\u00a0: ce n’est pas un site web public.",
  "design.error.capture_failed": "Impossible de capturer le site web\u00a0: {detail}",
  "design.error.compare_host_unconfirmed": "Confirmez que Mokun peut ouvrir {host}.",
  "design.error.compare_failed":
    "Impossible de comparer avec l’application en cours d’exécution\u00a0: {detail}",
  "design.error.choose_file": "Choisissez un fichier.",
  "design.error.too_many_brief_files": "Un message peut contenir au maximum {count} fichiers.",
  "design.error.attach_failed": "Impossible de joindre le fichier\u00a0: {detail}",
  "design.error.edit_alike_too_many":
    "Cette page compte plus de {count} éléments de ce type\u202f; demandez à Mokun de les modifier.",
  "design.error.edit_target_missing":
    "Cet élément ne figure pas dans le code source de la page (il est généré par un script ou se trouve dans un contenu intégré)\u202f; demandez à Mokun de le modifier.",
  "design.error.edit_not_an_image": "Choisissez une image à modifier.",
  "design.error.edit_image_refused":
    "Ce fichier n’est pas dans un format d’image affichable sur une page (PNG, JPEG, WebP, GIF ou AVIF).",
  "design.error.deck_not_found":
    "Cette page ne contient pas de présentation, il n’y a donc pas de notes à modifier.",
  "design.error.deck_slide_not_found":
    "Cette diapositive n’est plus dans la page\u202f; rechargez la présentation et réessayez.",
  "design.error.deck_last_slide": "Une présentation garde au moins une diapositive.",
  "design.error.edit_reorder_unplaceable":
    "Cet élément ne peut pas être déplacé à côté de celui que vous avez choisi sans modifier la mise en page\u202f; demandez à Mokun de le déplacer.",
  "design.error.edit_align_unplaceable":
    "La sélection ne peut pas être alignée ici (un conteneur parent flex ou grid avec une direction adaptée est nécessaire)\u202f; demandez à Mokun de l’aligner.",
  "design.error.comment_no_anchor": "Ce commentaire n’a aucun élément auquel s’ancrer.",
  "design.error.comments_full":
    "Cette page contient déjà {count} commentaires\u202f; résolvez-en ou supprimez-en quelques-uns d’abord.",
  "design.error.handoff_failed":
    "Impossible d’écrire les fichiers pour l’application\u00a0: {detail}",
  "design.error.request_failed": "Impossible de préparer la demande\u00a0: {detail}",
  "design.error.send_failed": "Impossible d’envoyer la demande.",
  "design.error.nothing_to_send": "Aucun commentaire à envoyer.",
  "design.warning.layout_pictures_partial":
    "Seules {count} mises en page sur {total} ont pu être converties en images.",
  "design.warning.layout_pictures_failed":
    "Les mises en page n’ont pas d’aperçu\u00a0: leur rendu a échoué ({detail}).",
  "design.warning.icons_unsafe": (a) =>
    a.count === 1
      ? "1 petite image SVG a été exclue du jeu d’icônes\u00a0: son fichier contient des scripts, des références externes, des styles ou des éléments impossibles à sécuriser pour une page web."
      : `${a.count} petites images SVG ont été exclues du jeu d’icônes\u00a0: leurs fichiers contiennent des scripts, des références externes, des styles ou des éléments impossibles à sécuriser pour une page web.`,
  "design.warning.components_capped":
    "Seules les {count} premières diapositives sur les {total} affichées ont été converties en composants.",
  "design.warning.slide_not_converted":
    "La diapositive {slide} n’a pas de composant\u00a0: sa conversion a échoué ({detail}).",
  "design.warning.component_pictures_failed":
    "Les composants {range} n’ont pas d’aperçu\u00a0: leur rendu a échoué ({detail}).",
  "design.warning.component_pictures_partial":
    "{count} composants sur {total} n’ont pas pu être convertis en images.",
  "design.warning.code_components_capped":
    "Seuls les {count} premiers composants sur les {total} trouvés dans le code ont été retenus.",
  "design.warning.code_components_described":
    "{count} composants sur {total} sont décrits d’après leur code source plutôt que rendus\u00a0: {detail}.",
  "design.warning.code_components_dropped":
    "{count} composants sur {total} ont été écartés\u00a0: ils n’ont pas pu être rendus et ne possèdent pas de balisage à décrire ({detail}).",
  "design.warning.code_components_tailwind_config":
    "Le thème Tailwind n’a pas pu être lu intégralement (une configuration, un plugin ou une feuille v3 a été ignoré)\u202f; certaines couleurs ou classes utilitaires personnalisées peuvent manquer.",
  "design.warning.code_components_tailwind_failed":
    "Les styles Tailwind n’ont pas pu être compilés\u202f; les composants ne conservent donc que leur propre CSS\u00a0: {detail}.",
  "design.warning.native_components_no_picture":
    "{count} composants SwiftUI sur {total} disposent d’une reproduction web, mais sans aperçu de référence du composant réel\u00a0: {detail}.",
  "design.warning.vector_pictures":
    "Les images vectorielles EMF/WMF sont conservées comme ressources, mais ne peuvent pas être affichées dans une page HTML.",
  "design.warning.font_embedding_restricted":
    "Le paquet intègre la police {family}, mais sa licence n’autorise pas son extraction depuis un document\u202f; aucun fichier de police n’a été écrit.",
  "design.warning.font_embedding_unsupported":
    "Le paquet intègre la police {family}, mais ses données sont compressées ou dans un format illisible par Mokun\u202f; aucun fichier de police n’a été écrit.",
  "design.warning.figma_no_colors":
    "Le fichier Figma ne déclare aucun style ni variable de couleur\u202f; les couleurs ont été déduites de l’usage qu’en font ses calques.",
  "design.warning.figma_fonts_missing":
    "Un fichier .fig ne contient pas de polices\u00a0: ajoutez les fichiers de police de {families} pour les charger.",
  "design.warning.icon_sheet_failed":
    "Certaines icônes n’ont pas d’aperçu sur les feuilles d’icônes\u00a0: leur rendu a échoué ({detail})."
};
